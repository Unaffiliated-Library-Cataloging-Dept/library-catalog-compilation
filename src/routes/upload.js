const express = require('express');
const multer = require('multer');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const fs = require('fs/promises');
const { selectAuthorityMatches } = require('../importHelpers');
const { recordImportErrors, runAuditedTransaction } = require('../services/auditService');
const {
  insertAssociatedCompiledEntries,
  insertAssociatedNewEntries,
  insertCompiledEntries,
  insertNewEntries,
  preprocessFile,
  validateParsedRecords,
} = require('../services/importService');

const router = express.Router();
const MAX_UPLOAD_SIZE = 20 * 1024 * 1024;
const UPLOAD_EXTENSIONS = new Set(['.htm', '.html', '.csv']);
const upload = multer({
  storage: multer.diskStorage({
    destination: os.tmpdir(),
    filename: (_req, file, callback) => {
      callback(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_SIZE, files: 1 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!UPLOAD_EXTENSIONS.has(extension)) {
      const error = new Error('Only .htm, .html, and .csv files are supported');
      error.statusCode = 400;
      callback(error);
      return;
    }
    callback(null, true);
  },
});

function receiveUpload(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) {
      next();
      return;
    }
    const statusCode = error.code === 'LIMIT_FILE_SIZE' ? 413 : (error.statusCode || 400);
    res.status(statusCode).json({ error: error.message });
  });
}

async function handleUpload(req, res, target) {
  if (!req.file) return res.status(400).json({ error: 'A file is required' });

  try {
    const parsed = await preprocessFile(req.file.path);
    const { newEntries, authorityMatches, parseErrors } = validateParsedRecords(parsed);
    await recordImportErrors({
      userId: req.session.userId,
      filename: req.file.originalname,
      errors: parseErrors,
    });
    const result = await runAuditedTransaction(req.session.userId, async (client) => {
      if (target === 'compiled-entries') {
        const insertedEntries = await insertCompiledEntries(client, newEntries);
        const insertedIdentifierSet = new Set(
          insertedEntries
            .map((entry) => entry.associated_record_identifier)
            .filter((identifier) => identifier != null)
        );
        const eligibleAuthorityMatches = authorityMatches.filter(
          ([associatedRecordId]) => insertedIdentifierSet.has(associatedRecordId)
        );
        const importedAuthorityMatches = selectAuthorityMatches(
          eligibleAuthorityMatches,
          insertedIdentifierSet
        );
        await insertAssociatedCompiledEntries(client, importedAuthorityMatches);
        return {
          compiledEntries: insertedEntries.length,
          authorityMatches: importedAuthorityMatches.length,
          skippedCompiledEntries: newEntries.length - insertedEntries.length,
          skippedAuthorityMatches: eligibleAuthorityMatches.length - importedAuthorityMatches.length,
          skippedRows: parseErrors.length,
        };
      }

      const insertedEntries = await insertNewEntries(client, newEntries);
      const insertedIdentifierSet = new Set(
        insertedEntries
          .map((entry) => entry.record_identifier)
          .filter((identifier) => identifier != null)
      );
      const eligibleAuthorityMatches = authorityMatches.filter(
        ([associatedRecordId]) => insertedIdentifierSet.has(associatedRecordId)
      );
      const importedAuthorityMatches = selectAuthorityMatches(
        eligibleAuthorityMatches,
        insertedIdentifierSet
      );
      await insertAssociatedNewEntries(client, importedAuthorityMatches);
      return {
        newEntries: insertedEntries.length,
        authorityMatches: importedAuthorityMatches.length,
        skippedNewEntries: newEntries.length - insertedEntries.length,
        skippedAuthorityMatches: eligibleAuthorityMatches.length - importedAuthorityMatches.length,
        skippedRows: parseErrors.length,
      };
    });
    res.json(result);
  } catch (error) {
    if (error.statusCode === 422) {
      return res.status(422).json({ error: error.message });
    }
    console.error('File import failed:', error);
    res.status(500).json({ error: 'File import failed' });
  } finally {
    try {
      await fs.unlink(req.file.path);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('Failed to remove uploaded temporary file:', error);
      }
    }
  }
}

router.post('/upload', receiveUpload, (req, res) => handleUpload(req, res, 'new-entries'));
router.post('/upload/new-entries', receiveUpload, (req, res) => handleUpload(req, res, 'new-entries'));
router.post('/upload/compiled-entries', receiveUpload, (req, res) => (
  handleUpload(req, res, 'compiled-entries')
));

module.exports = router;

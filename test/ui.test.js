const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { describe, it } = require('node:test');

const html = readFileSync(require.resolve('../public/index.html'), 'utf8');
const app = readFileSync(require.resolve('../public/app.js'), 'utf8');

describe('catalog upload controls', () => {
  it('shows separately labelled upload buttons linked to the correct file inputs', () => {
    for (const [target, label] of [
      ['new-entries', 'New Entries'],
      ['compiled-entries', 'Compiled Entries'],
    ]) {
      const buttonId = `upload-${target}-btn`;
      const inputId = `upload-${target}-file`;
      assert.match(
        html,
        new RegExp(
          `<button id="${buttonId}" type="button" aria-controls="${inputId}">\\s*Upload to ${label}\\s*</button>`
        )
      );
      assert.match(
        html,
        new RegExp(`<input type="file" id="${inputId}" accept="\\.htm,\\.html,\\.csv" hidden>`)
      );
      assert.match(app, new RegExp(`els\\.${buttonId.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())}\\.addEventListener\\('click'`));
      assert.match(app, new RegExp(`els\\.${inputId.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())}\\.addEventListener\\('change'`));
      const buttonProperty = buttonId.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      const inputProperty = inputId.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      assert.ok(app.includes(`uploadFile(els.${buttonProperty}, els.${inputProperty}, '${target}')`));
    }
    assert.match(app, /fetch\(`\/api\/upload\/\$\{target\}`/);
  });
});

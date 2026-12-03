import csv
from datetime import date
import math
from classes import DataClasses as dc
import re


class CSVParser():
    def __init__(self):
        self.compilation = []
        self.matches = []
        self.errors = []
    
    def read_csv(self, path):
        ''' Creates an EntryParser object based on the provided path then calls the EntryParser's "parse_html" function.

        Parameters:
        html_path (path): The file path for the HTML file to be parsed

        Returns:
        compilation (list): List of CompiledRecord data classes representing all parent entries
        matches (list): List of AuthorityMatch data classes representing all of the parsed match entries.
        '''

        self.compilation = []
        self.matches = []
        self.errors = []
        with open(path, "r", encoding="utf-8-sig", newline="") as file:
            reader = csv.reader(file, strict=True)
            current_reference = ""
            while True:
                row_number = reader.line_num + 1
                try:
                    row = next(reader)
                except StopIteration:
                    break
                except csv.Error as error:
                    self._record_error(row_number, str(error))
                    continue

                if not row or not any(cell.strip() for cell in row):
                    continue
                try:
                    row_class = self.classify_row(row[0].strip())

                    if row_class == "authority_match":
                        if len(row) < 4:
                            raise ValueError("Authority row has fewer than four columns")
                        confidence = float(row[0].strip()[:-1])
                        if not math.isfinite(confidence) or not 0 <= confidence <= 100:
                            raise ValueError("Authority confidence must be between 0 and 100")
                        reference = row[1].strip()
                        if not reference:
                            raise ValueError("Authority row is missing its reference")
                        tag = row[2].strip()
                        if not re.fullmatch(r"\d{3}(?:\s+\d{1,2})?", tag):
                            raise ValueError("Authority row has an invalid tag")
                        self.matches.append(
                            dc.AuthorityMatch(
                                confidence,
                                reference,
                                current_reference or None,
                                tag,
                                row[3],
                                self.clean_subfields(row[3]),
                                self.find_notes(row)
                            )
                        )

                    elif row_class == "compiled_record":
                        if len(row) < 2:
                            raise ValueError("Compiled record row has fewer than two columns")
                        reference = current_reference.strip()
                        if not reference:
                            raise ValueError("Compiled record row has no control number")
                        record_date = row[6] if len(row) > 6 else ""
                        self._validate_date(record_date)
                        self.compilation.append(
                            dc.CompiledRecord(
                                reference,
                                row[0].strip(),
                                row[1],
                                self.clean_subfields(row[1]),
                                record_date,
                                self.find_notes(row)
                            )
                        )

                    elif row[0].strip():
                        current_reference = row[0].strip()
                    else:
                        raise ValueError("Reference row is missing its control number")
                except (TypeError, ValueError, OverflowError) as error:
                    self._record_error(row_number, str(error), row)

    def _record_error(self, row_number, message, row=None):
        self.errors.append({
            "row_number": row_number,
            "message": message,
            "row": row,
        })

    @staticmethod
    def _validate_date(value):
        value = str(value).strip()
        if not value:
            return
        iso_date = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", value)
        slash_date = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", value)
        if iso_date:
            year, month, day = map(int, iso_date.groups())
        elif slash_date:
            month, day, year = map(int, slash_date.groups())
        else:
            raise ValueError(f"Invalid date value: {value}")
        date(year, month, day)

    @staticmethod
    def classify_row(heading):
        ''' Creates an EntryParser object based on the provided path then calls the EntryParser's "parse_html" function.

        Parameters:
        html_path (path): The file path for the HTML file to be parsed

        Returns:
        str: A string 
        '''
        #Determines the type of row based on the first cell
        if heading.endswith('%'):
            return "authority_match"
        elif re.search(r"^\d{3} \d{1,2}$", heading):
            return "compiled_record"
        else:
            return "reference"

    @staticmethod
    def clean_subfields(entry):
        ''' Searches the provided string for any subfields that can be removed from an entry's field
        Presently, we can ignore subfields "$e, $4, $6 and $8"

        Parameters:
        entry (str): The file path for the HTML file to be parsed

        Returns:
        str: The entry without the text in between relevant subfields. 

        '''
        return re.sub(r'\$(?:e|4|6|8)[^$]*', '', entry)

    @staticmethod
    def find_notes(rows):
        ''' Checks relevant columns in a provided row for any text.

        Parameters:
        rows (list): The rows to extract the possible notes from

        Returns:
        note (str): The text extracted from the proper column
        None: Returns none if no text is found
        '''

        return next(
            (rows[index].strip() for index in (5, 7) if len(rows) > index and rows[index].strip()),
            None,
        )
        
    def get_compiled(self):
        return self.compilation

    def get_matches(self):
        return self.matches

    def get_errors(self):
        return self.errors
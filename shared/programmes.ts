// St. Lawrence University faculties and programmes, carried over from the
// prototype. The database copy (migration 0002) is what the API checks against;
// this list keeps the screens and registration-number parsing in step with it.

export interface Programme {
  code: string;
  name: string;
  faculty: string;
}

export const FACULTIES: Array<{ name: string; programmes: Array<{ code: string; name: string }> }> = [
  {
    name: 'Faculty of Science & Technology',
    programmes: [
      { code: 'BAIT', name: 'Bachelor of Information Technology' },
      { code: 'BRIM', name: 'Bachelor of Records & Information Management' },
      { code: 'BSTE', name: 'Bachelor of Science in Telecommunications Engineering' },
      { code: 'BSCE', name: 'Bachelor of Science in Computer Engineering' },
      { code: 'BCS', name: 'Bachelor of Cyber Security' },
      { code: 'BACS', name: 'Bachelor of Science in Computer Science' },
      { code: 'BSPH', name: 'Bachelor of Science in Public Health' },
      { code: 'BMRHI', name: 'Bachelor of Medical Records & Health Informatics' },
      { code: 'BIAD', name: 'Bachelor of Industrial Art & Design' },
      { code: 'DIT', name: 'Diploma in Information Technology' },
      { code: 'DMRHI', name: 'Diploma in Medical Records & Health Informatics' },
      { code: 'DSPH', name: 'Diploma of Science in Public Health' },
      { code: 'NDILD', name: 'National Diploma in Interior & Landscape Design' },
      { code: 'NDFD', name: 'National Diploma in Fashion & Design' },
      { code: 'NCICT', name: 'National Certificate in Communication & IT' },
      { code: 'NCFD', name: 'National Certificate in Fashion & Design' },
    ],
  },
  {
    name: 'Faculty of Business Administration & Management',
    programmes: [
      { code: 'MBA', name: 'Masters of Business Administration & Management' },
      { code: 'BPSM', name: 'Bachelor of Procurement & Supply Chain Management' },
      { code: 'BBA', name: 'Bachelor of Business Administration' },
      { code: 'BMF', name: 'Bachelor of Microfinance & Co-operative Management' },
      { code: 'BHRM', name: 'Bachelor of Human Resource Management' },
      { code: 'BTHM', name: 'Bachelor of Tourism & Hospitality Management' },
      { code: 'BAEC', name: 'Bachelor of Economics' },
      { code: 'BSTAT', name: 'Bachelor of Statistics' },
      { code: 'DBA', name: 'Diploma in Business Administration' },
      { code: 'DTHM', name: 'Diploma in Tourism & Hospitality Management' },
      { code: 'NCBA', name: 'National Certificate in Business Administration' },
    ],
  },
  {
    name: 'Faculty of Education',
    programmes: [
      { code: 'MEAM', name: 'Masters of Education Administration & Management' },
      { code: 'PGDE', name: 'Postgraduate Diploma in Education' },
      { code: 'PGDELM', name: 'Postgraduate Diploma in Educational Leadership & Management' },
      { code: 'BAED', name: 'Bachelor of Education (Secondary) Arts' },
      { code: 'BEDP', name: 'Bachelor of Education – Primary (In-Service)' },
      { code: 'BEDS', name: 'Bachelor of Education – Secondary (In-Service)' },
      { code: 'DEP', name: 'Diploma in Education – Primary' },
      { code: 'HEAC', name: 'Higher Education Access Certificate' },
      { code: 'CELP', name: 'Certificate in English Language Proficiency' },
      { code: 'CUSL', name: 'Certificate in Uganda Sign Language & Communication' },
    ],
  },
  {
    name: 'Faculty of Arts & Social Sciences',
    programmes: [
      { code: 'BAPA', name: 'Bachelor of Public Administration & Management' },
      { code: 'BADI', name: 'Bachelor of Diplomacy & International Relations' },
      { code: 'BMC', name: 'Bachelor of Mass Communication & Journalism' },
      { code: 'BASA', name: 'Bachelor of Social Work & Social Administration' },
      { code: 'BADS', name: 'Bachelor of Development Studies' },
      { code: 'DPA', name: 'Diploma in Public Administration & Management' },
      { code: 'DMC', name: 'Diploma in Mass Communication & Journalism' },
      { code: 'DSW', name: 'Diploma in Social Work & Social Administration' },
    ],
  },
];

export const PROGRAMMES: Programme[] = FACULTIES.flatMap((f) =>
  f.programmes.map((p) => ({ ...p, faculty: f.name }))
);

const BY_CODE = new Map(PROGRAMMES.map((p) => [p.code, p]));

export function findProgramme(code: string | null | undefined): Programme | null {
  return code ? BY_CODE.get(code.toUpperCase()) ?? null : null;
}

/** Registration numbers start with a programme code and a slash, e.g. BAIT/2025/001. */
export function normaliseRegNumber(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function programmeCodeFromReg(regNumber: string): string | null {
  const match = normaliseRegNumber(regNumber).match(/^([A-Z0-9]+)\/.+$/);
  return match && BY_CODE.has(match[1]) ? match[1] : null;
}

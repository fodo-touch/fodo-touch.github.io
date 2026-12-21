/** code: 'inaccessible' (folder hilang/izin dicabut), 'unsupported', 'full', 'failed' */
export class ExportLocationError extends Error {
  constructor(code, message) { super(message); this.name = 'ExportLocationError'; this.code = code; }
}

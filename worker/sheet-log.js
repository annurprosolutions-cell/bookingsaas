// Tab Log studio (BSD 4: masa | pelaku | tindakan | sasaran | butiran). TIADA nama/telefon/emel pelanggan.
// Dikekalkan sehingga 5,000 baris: baris lama dipotong apabila ditulis.
import { valuesAppend, spreadsheetGet, spreadsheetBatchUpdate, a1, lastRowOf } from './lib/google.js';
import { LOG_MAX_ROWS } from '../js/core/sheet-schema.js';

export async function appendLog(fetchFn, access, sheetId, rows) {
  const r = await valuesAppend(fetchFn, access, sheetId, a1('Log', 'A1'), rows);
  const last = lastRowOf(r && r.updates && r.updates.updatedRange);
  const lebihan = last - 1 - LOG_MAX_ROWS;
  if (lebihan > 100) {
    // Potong secara berkumpulan (bukan setiap tulisan) untuk jimat kuota
    const meta = await spreadsheetGet(fetchFn, access, sheetId);
    const log = (meta.sheets || []).find((s) => s.properties.title === 'Log');
    if (log) {
      await spreadsheetBatchUpdate(fetchFn, access, sheetId, [
        { deleteDimension: { range: { sheetId: log.properties.sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 1 + lebihan } } }
      ]);
    }
  }
  return last;
}

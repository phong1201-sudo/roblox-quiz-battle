// Kiểm tra một bộ nhiệm vụ theo luật ở docs/01_KIEN_TRUC.md §3. Hàm thuần, trả về danh sách lỗi.
import { layCacManh } from './van-ban.js';

const TRANG_THAI = ['nhap', 'da_doi_chieu'];
const NGUON_BAT_BUOC = ['bo_sach', 'bai', 'doi_chieu_boi', 'ngay_doi_chieu'];

/**
 * @param {object} bo  nội dung một file JSON
 * @param {{ laMau?: boolean }} tuyChon  laMau = file nằm trong content/_mau/
 * @returns {string[]} lỗi; mảng rỗng = hợp lệ
 */
export function kiemTraBo(bo, { laMau = false } = {}) {
  const loi = [];
  const them = (s) => loi.push(s);

  if (!bo || typeof bo !== 'object') return ['File không phải object JSON'];
  if (!bo.id) them('Thiếu "id" của bộ');
  if (!bo.game) them('Thiếu "game"');
  if (!TRANG_THAI.includes(bo.trang_thai)) them(`"trang_thai" phải là ${TRANG_THAI.join(' hoặc ')}`);

  if (bo.trang_thai === 'da_doi_chieu') {
    for (const k of NGUON_BAT_BUOC) {
      if (!String(bo.nguon?.[k] ?? '').trim()) them(`Đã đánh dấu "da_doi_chieu" nhưng nguon.${k} còn trống`);
    }
  }
  if (laMau && bo.trang_thai !== 'nhap') them('File trong content/_mau/ chỉ được ở trạng thái "nhap"');

  if (!Array.isArray(bo.nhiem_vu) || bo.nhiem_vu.length === 0) {
    them('"nhiem_vu" phải là mảng không rỗng');
    return loi;
  }

  const idNhiemVu = new Set();
  for (const [i, nv] of bo.nhiem_vu.entries()) {
    const ten = `nhiem_vu[${i}]${nv?.id ? ` (${nv.id})` : ''}`;
    if (!nv?.id) them(`${ten}: thiếu "id"`);
    else if (idNhiemVu.has(nv.id)) them(`${ten}: trùng id nhiệm vụ`);
    else idNhiemVu.add(nv.id);

    if (bo.game === 'G01') kiemTraNhiemVuG01(nv, ten, them);
  }
  return loi;
}

function kiemTraNhiemVuG01(nv, ten, them) {
  if (!String(nv.yeu_cau ?? '').trim()) them(`${ten}: thiếu "yeu_cau"`);
  if (!Array.isArray(nv.van_ban?.doan) || nv.van_ban.doan.length === 0) {
    them(`${ten}: thiếu van_ban.doan`);
    return;
  }

  // id mảnh phải duy nhất trong văn bản
  const daGap = new Set();
  for (const doan of nv.van_ban.doan) {
    if (!Array.isArray(doan)) { them(`${ten}: mỗi đoạn phải là mảng`); continue; }
    for (const pt of doan) {
      if (pt && typeof pt === 'object') {
        if (typeof pt.id !== 'string' || typeof pt.t !== 'string') them(`${ten}: mảnh phải có "id" và "t" dạng chuỗi`);
        else if (daGap.has(pt.id)) them(`${ten}: trùng id mảnh "${pt.id}"`);
        else daGap.add(pt.id);
      } else if (typeof pt !== 'string') {
        them(`${ten}: phần tử đoạn phải là chuỗi hoặc mảnh`);
      }
    }
  }

  const cacManh = layCacManh(nv.van_ban);
  const batBuoc = nv.bang_chung?.bat_buoc;
  const chapNhan = nv.bang_chung?.chap_nhan ?? [];
  if (!Array.isArray(batBuoc) || batBuoc.length === 0) {
    them(`${ten}: bang_chung.bat_buoc phải có ít nhất một id`);
    return;
  }
  for (const id of [...batBuoc, ...chapNhan]) {
    if (!cacManh.has(id)) them(`${ten}: bằng chứng "${id}" không có trong văn bản`);
  }
  for (const id of chapNhan) {
    if (batBuoc.includes(id)) them(`${ten}: "${id}" vừa bắt buộc vừa chấp nhận`);
  }

  const toiThieu = nv.bang_chung.toi_thieu;
  if (toiThieu !== undefined && (!Number.isInteger(toiThieu) || toiThieu < 1 || toiThieu > batBuoc.length)) {
    them(`${ten}: toi_thieu phải là số nguyên từ 1 đến ${batBuoc.length}`);
  }

  const nhieu = [...cacManh.keys()].filter((id) => !batBuoc.includes(id) && !chapNhan.includes(id));
  if (nhieu.length === 0) them(`${ten}: cần ít nhất một mảnh nhiễu, nếu không người chơi chỉ cần bấm hết`);
  for (const id of nhieu) {
    if (!String(nv.phan_hoi?.[id] ?? '').trim()) them(`${ten}: mảnh nhiễu "${id}" thiếu lời giải thích trong phan_hoi`);
  }
  for (const id of Object.keys(nv.phan_hoi ?? {})) {
    if (!cacManh.has(id)) them(`${ten}: phan_hoi có id "${id}" không tồn tại trong văn bản`);
  }
}

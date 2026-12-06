// Đo "Hiểu yêu cầu": so các từ con gạch trong đề với tu_khoa của nhiệm vụ.
// Chỉ báo kết quả, KHÔNG chặn nộp bài và KHÔNG tính vào mức đạt của G01.

/** Tách câu thành các từ (theo khoảng trắng), bỏ dấu câu hai đầu, chữ thường. */
export function tachTu(cau) {
  return String(cau ?? '')
    .split(/\s+/)
    .map(chuanHoa)
    .filter(Boolean);
}

export function chuanHoa(tu) {
  return String(tu ?? '').toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/**
 * @param {object} nhiemVu   có yeu_cau và tu_khoa (mảng cụm từ, vd ["chăm chỉ", "cẩn thận"])
 * @param {number[]} viTriDaGach  vị trí (từ 0) các từ con đã gạch trong tachTu(yeu_cau)
 * @returns {null | { trung: string[], sot: string[], so_tu_thua: number, ti_le: number }}
 *   null nếu nhiệm vụ không khai báo tu_khoa.
 *   Một cụm được tính "trúng" khi mọi từ của cụm đều được gạch ở một chỗ xuất hiện liền nhau trong đề.
 */
export function chamTuKhoa(nhiemVu, viTriDaGach) {
  const cum = nhiemVu.tu_khoa;
  if (!Array.isArray(cum) || cum.length === 0) return null;

  const tu = tachTu(nhiemVu.yeu_cau);
  const gach = new Set((viTriDaGach ?? []).filter((i) => Number.isInteger(i) && i >= 0 && i < tu.length));
  const viTriCuaTuKhoa = new Set();
  const trung = [];
  const sot = [];

  for (const c of cum) {
    const tuCum = tachTu(c);
    const cacCho = timCho(tu, tuCum);
    const choTrung = cacCho.find((bd) => tuCum.every((_, k) => gach.has(bd + k)));
    cacCho.forEach((bd) => tuCum.forEach((_, k) => viTriCuaTuKhoa.add(bd + k)));
    (choTrung === undefined ? sot : trung).push(c);
  }

  const soTuThua = [...gach].filter((i) => !viTriCuaTuKhoa.has(i)).length;
  return { trung, sot, so_tu_thua: soTuThua, ti_le: Math.round((trung.length / cum.length) * 100) / 100 };
}

/** Các vị trí bắt đầu mà dãy tuCum xuất hiện liền nhau trong tu. */
export function timCho(tu, tuCum) {
  const ketQua = [];
  if (tuCum.length === 0) return ketQua;
  for (let i = 0; i + tuCum.length <= tu.length; i++) {
    if (tuCum.every((w, k) => tu[i + k] === w)) ketQua.push(i);
  }
  return ketQua;
}

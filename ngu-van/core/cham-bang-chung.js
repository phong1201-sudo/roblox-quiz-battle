// Lõi chấm G01 — Truy Tìm Bằng Chứng. Đặc tả: docs/G01_TRUY_TIM_BANG_CHUNG.md §1.
import { layCacManh } from './van-ban.js';

export const MUC = Object.freeze({
  DAT: 'dat',
  GAN_DAT: 'gan_dat',
  CHUA_DAT: 'chua_dat',
  BO_QUA: 'bo_qua',
});

/**
 * Chấm một lượt chọn.
 * @param {object} nhiemVu  nhiệm vụ G01 (đã qua kiểm tra nội dung)
 * @param {string[]} daChon id các mảnh người chơi đã chọn
 * @returns {{
 *   muc: string,
 *   chiSo: { do_day_du: number, do_chinh_xac: number|null },
 *   chiTiet: { dung: string[], chap_nhan: string[], thua: string[], bo_sot: string[] }
 * }}
 */
export function chamBangChung(nhiemVu, daChon) {
  const cacManh = layCacManh(nhiemVu.van_ban);
  const batBuoc = nhiemVu.bang_chung.bat_buoc;
  const chapNhan = new Set(nhiemVu.bang_chung.chap_nhan ?? []);
  const toiThieu = nhiemVu.bang_chung.toi_thieu ?? batBuoc.length;

  // Bỏ trùng và bỏ id không phải mảnh của văn bản này (dữ liệu từ giao diện không đáng tin).
  const chon = [...new Set(daChon ?? [])].filter((id) => cacManh.has(id));
  const chonSet = new Set(chon);

  const dung = batBuoc.filter((id) => chonSet.has(id));
  const chapNhanDaChon = chon.filter((id) => chapNhan.has(id));
  const thua = chon.filter((id) => !batBuoc.includes(id) && !chapNhan.has(id));
  const boSot = batBuoc.filter((id) => !chonSet.has(id));

  const doDayDu = batBuoc.length === 0 ? 1 : dung.length / batBuoc.length;
  const doChinhXac = chon.length === 0 ? null : (dung.length + chapNhanDaChon.length) / chon.length;

  let muc;
  if (chon.length === 0) muc = MUC.BO_QUA;
  else if (dung.length >= toiThieu && thua.length === 0) muc = MUC.DAT;
  else if (dung.length >= 1) muc = MUC.GAN_DAT;
  else muc = MUC.CHUA_DAT;

  return {
    muc,
    chiSo: { do_day_du: lamTron(doDayDu), do_chinh_xac: doChinhXac === null ? null : lamTron(doChinhXac) },
    chiTiet: { dung, chap_nhan: chapNhanDaChon, thua, bo_sot: boSot },
  };
}

/**
 * Gợi ý trước khi cho làm lại: chỉ nói số lượng, không lộ đáp án.
 * "Còn thiếu" tính theo toi_thieu, không theo tổng số bằng chứng bắt buộc.
 */
export function goiYLamLai(nhiemVu, ketQua) {
  const toiThieu = nhiemVu.bang_chung.toi_thieu ?? nhiemVu.bang_chung.bat_buoc.length;
  return {
    con_thieu: Math.max(0, toiThieu - ketQua.chiTiet.dung.length),
    khong_phu_hop: ketQua.chiTiet.thua.length,
  };
}

function lamTron(x) {
  return Math.round(x * 100) / 100;
}

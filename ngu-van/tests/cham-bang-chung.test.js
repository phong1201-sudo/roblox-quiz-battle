import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chamBangChung, goiYLamLai, MUC } from '../core/cham-bang-chung.js';

const mau = JSON.parse(readFileSync(new URL('../content/_mau/g01-mau.json', import.meta.url), 'utf8'));
const nv1 = mau.nhiem_vu[0]; // bat_buoc m1 m3 m4, không chap_nhan
const nv2 = mau.nhiem_vu[1]; // bat_buoc m3 m4, chap_nhan m2, toi_thieu 2

test('đúng: chọn đủ, không thừa → dat', () => {
  const kq = chamBangChung(nv1, ['m1', 'm3', 'm4']);
  assert.equal(kq.muc, MUC.DAT);
  assert.deepEqual(kq.chiSo, { do_day_du: 1, do_chinh_xac: 1 });
  assert.deepEqual(kq.chiTiet.bo_sot, []);
});

test('thiếu: chọn đúng một phần → gan_dat, có bỏ sót', () => {
  const kq = chamBangChung(nv1, ['m1']);
  assert.equal(kq.muc, MUC.GAN_DAT);
  assert.equal(kq.chiSo.do_day_du, 0.33);
  assert.equal(kq.chiSo.do_chinh_xac, 1);
  assert.deepEqual(kq.chiTiet.bo_sot, ['m3', 'm4']);
  assert.deepEqual(goiYLamLai(nv1, kq), { con_thieu: 2, khong_phu_hop: 0 });
});

test('thừa: đủ bằng chứng nhưng chọn thêm nhiễu → gan_dat', () => {
  const kq = chamBangChung(nv1, ['m1', 'm3', 'm4', 'm5']);
  assert.equal(kq.muc, MUC.GAN_DAT);
  assert.deepEqual(kq.chiTiet.thua, ['m5']);
  assert.equal(kq.chiSo.do_chinh_xac, 0.75);
  assert.deepEqual(goiYLamLai(nv1, kq), { con_thieu: 0, khong_phu_hop: 1 });
});

test('sai: chỉ chọn nhiễu → chua_dat', () => {
  const kq = chamBangChung(nv1, ['m2', 'm6']);
  assert.equal(kq.muc, MUC.CHUA_DAT);
  assert.equal(kq.chiSo.do_day_du, 0);
  assert.equal(kq.chiSo.do_chinh_xac, 0);
});

test('bỏ qua: không chọn gì → bo_qua, độ chính xác null', () => {
  for (const chon of [[], undefined, null]) {
    const kq = chamBangChung(nv1, chon);
    assert.equal(kq.muc, MUC.BO_QUA);
    assert.equal(kq.chiSo.do_chinh_xac, null);
  }
});

test('chấp nhận: chọn thêm mảnh chap_nhan không bị tính thừa', () => {
  const kq = chamBangChung(nv2, ['m2', 'm3', 'm4']);
  assert.equal(kq.muc, MUC.DAT);
  assert.deepEqual(kq.chiTiet.chap_nhan, ['m2']);
  assert.equal(kq.chiSo.do_chinh_xac, 1);
});

test('chấp nhận không thay được bằng chứng bắt buộc', () => {
  const kq = chamBangChung(nv2, ['m2', 'm3']);
  assert.equal(kq.muc, MUC.GAN_DAT);
  assert.deepEqual(goiYLamLai(nv2, kq), { con_thieu: 1, khong_phu_hop: 0 });
});

test('toi_thieu thấp hơn số bắt buộc: đủ toi_thieu là dat', () => {
  const nv = structuredClone(nv1);
  nv.bang_chung.toi_thieu = 2;
  const kq = chamBangChung(nv, ['m1', 'm4']);
  assert.equal(kq.muc, MUC.DAT);
  assert.deepEqual(kq.chiTiet.bo_sot, ['m3']);
});

test('dữ liệu bẩn từ giao diện: trùng và id lạ bị bỏ qua', () => {
  const kq = chamBangChung(nv1, ['m1', 'm1', 'm3', 'm4', 'khong-ton-tai']);
  assert.equal(kq.muc, MUC.DAT);
  assert.deepEqual(kq.chiTiet.thua, []);
});

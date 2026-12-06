import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kiemTraBo } from '../core/kiem-tra-noi-dung.js';

const mau = JSON.parse(readFileSync(new URL('../content/_mau/g01-mau.json', import.meta.url), 'utf8'));
const coLoi = (loi, doan) => assert.ok(loi.some((l) => l.includes(doan)), `không thấy lỗi chứa "${doan}" trong:\n${loi.join('\n')}`);

test('bộ mẫu hợp lệ', () => {
  assert.deepEqual(kiemTraBo(mau, { laMau: true }), []);
});

test('đánh dấu đã đối chiếu mà thiếu nguồn bị chặn', () => {
  const bo = structuredClone(mau);
  bo.trang_thai = 'da_doi_chieu';
  const loi = kiemTraBo(bo);
  coLoi(loi, 'nguon.bo_sach');
  coLoi(loi, 'nguon.doi_chieu_boi');
});

test('đã đối chiếu, đủ nguồn → hợp lệ (ngoài _mau)', () => {
  const bo = structuredClone(mau);
  bo.trang_thai = 'da_doi_chieu';
  Object.assign(bo.nguon, { bo_sach: 'X', bai: 'Bài 1', doi_chieu_boi: 'Đại vương', ngay_doi_chieu: '2026-12-06' });
  assert.deepEqual(kiemTraBo(bo), []);
});

test('file trong _mau không được ở trạng thái đã đối chiếu', () => {
  const bo = structuredClone(mau);
  bo.trang_thai = 'da_doi_chieu';
  Object.assign(bo.nguon, { bo_sach: 'X', bai: 'Bài 1', doi_chieu_boi: 'A', ngay_doi_chieu: 'B' });
  coLoi(kiemTraBo(bo, { laMau: true }), '_mau');
});

test('bằng chứng trỏ tới mảnh không tồn tại', () => {
  const bo = structuredClone(mau);
  bo.nhiem_vu[0].bang_chung.bat_buoc.push('m99');
  coLoi(kiemTraBo(bo), '"m99" không có trong văn bản');
});

test('mảnh nhiễu thiếu giải thích', () => {
  const bo = structuredClone(mau);
  delete bo.nhiem_vu[0].phan_hoi.m6;
  coLoi(kiemTraBo(bo), 'mảnh nhiễu "m6" thiếu lời giải thích');
});

test('không có mảnh nhiễu nào', () => {
  const bo = structuredClone(mau);
  const nv = bo.nhiem_vu[0];
  nv.bang_chung.bat_buoc = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'];
  coLoi(kiemTraBo(bo), 'cần ít nhất một mảnh nhiễu');
});

test('trùng id mảnh, trùng id nhiệm vụ, toi_thieu sai', () => {
  const bo = structuredClone(mau);
  bo.nhiem_vu[0].van_ban.doan[0].push({ id: 'm1', t: 'lặp' });
  bo.nhiem_vu[1].id = 'nv1';
  bo.nhiem_vu[1].bang_chung.toi_thieu = 5;
  const loi = kiemTraBo(bo);
  coLoi(loi, 'trùng id mảnh "m1"');
  coLoi(loi, 'trùng id nhiệm vụ');
  coLoi(loi, 'toi_thieu');
});

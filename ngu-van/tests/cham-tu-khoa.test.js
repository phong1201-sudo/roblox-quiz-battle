import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chamTuKhoa, tachTu } from '../core/cham-tu-khoa.js';
import { kiemTraBo } from '../core/kiem-tra-noi-dung.js';

const mau = JSON.parse(readFileSync(new URL('../content/_mau/g01-mau.json', import.meta.url), 'utf8'));
const nv = mau.nhiem_vu[0];
const tu = tachTu(nv.yeu_cau);
const viTri = (...cacTu) => cacTu.map((w) => tu.indexOf(w));

test('tách từ bỏ dấu câu, chữ thường', () => {
  assert.deepEqual(tachTu('Tìm chi tiết, “cẩn thận”.'), ['tìm', 'chi', 'tiết', 'cẩn', 'thận']);
});

test('gạch đủ các cụm từ khóa', () => {
  const kq = chamTuKhoa(nv, viTri('chăm', 'chỉ', 'cẩn', 'thận'));
  assert.deepEqual(kq, { trung: ['chăm chỉ', 'cẩn thận'], sot: [], so_tu_thua: 0, ti_le: 1 });
});

test('gạch thiếu một nửa cụm thì cụm đó tính là sót', () => {
  const kq = chamTuKhoa(nv, viTri('chăm', 'cẩn', 'thận'));
  assert.deepEqual(kq.sot, ['chăm chỉ']);
  assert.equal(kq.ti_le, 0.5);
});

test('gạch từ không phải từ khóa thì đếm thừa; không gạch gì', () => {
  assert.equal(chamTuKhoa(nv, viTri('tìm', 'bà')).so_tu_thua, 2);
  assert.equal(chamTuKhoa(nv, []).ti_le, 0);
});

test('không khai báo tu_khoa thì trả null; vị trí lạ bị bỏ', () => {
  assert.equal(chamTuKhoa(mau.nhiem_vu[1], [0]), null);
  assert.equal(chamTuKhoa(nv, [999, -1, 1.5]).so_tu_thua, 0);
});

test('kiểm tra nội dung: từ khóa không có trong đề, trang thiếu/trùng đoạn', () => {
  const bo = structuredClone(mau);
  bo.nhiem_vu[0].tu_khoa.push('dũng cảm');
  bo.nhiem_vu[0].trang = [{ ten: 'A', doan: [0, 1] }, { ten: '', doan: [1] }];
  const loi = kiemTraBo(bo).join('\n');
  assert.match(loi, /"dũng cảm" không có nguyên văn/);
  assert.match(loi, /đoạn 1 nằm ở cả/);
  assert.match(loi, /đoạn 2 chưa thuộc trang nào/);
  assert.match(loi, /thiếu "ten"/);
});

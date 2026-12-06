#!/usr/bin/env node
// Kiểm tra toàn bộ ngu-van/content/**/*.json. Thoát mã 1 nếu có lỗi.
// Chạy: npm run nv:kiem-tra
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kiemTraBo } from '../core/kiem-tra-noi-dung.js';

const goc = join(dirname(fileURLToPath(import.meta.url)), '..', 'content');

function lietKe(thuMuc) {
  return readdirSync(thuMuc).flatMap((ten) => {
    const p = join(thuMuc, ten);
    if (statSync(p).isDirectory()) return lietKe(p);
    return ten.endsWith('.json') ? [p] : [];
  });
}

const files = lietKe(goc);
const idBo = new Map();
let soLoi = 0;

for (const f of files) {
  const tenNgan = relative(goc, f);
  let bo;
  try {
    bo = JSON.parse(readFileSync(f, 'utf8'));
  } catch (e) {
    console.log(`✗ ${tenNgan}: JSON hỏng — ${e.message}`);
    soLoi++;
    continue;
  }
  const loi = kiemTraBo(bo, { laMau: tenNgan.split(sep)[0] === '_mau' });
  if (bo?.id) {
    if (idBo.has(bo.id)) loi.push(`id bộ "${bo.id}" trùng với ${idBo.get(bo.id)}`);
    else idBo.set(bo.id, tenNgan);
  }
  if (loi.length) {
    console.log(`✗ ${tenNgan}`);
    for (const l of loi) console.log(`   - ${l}`);
    soLoi += loi.length;
  } else {
    console.log(`✓ ${tenNgan} (${bo.trang_thai}, ${bo.nhiem_vu.length} nhiệm vụ)`);
  }
}

console.log(soLoi ? `\n${soLoi} lỗi.` : `\nHợp lệ: ${files.length} file.`);
process.exit(soLoi ? 1 : 0);

// Tiện ích đọc văn bản theo lược đồ "đoạn / mảnh" (xem docs/01_KIEN_TRUC.md §3.1).
// Hàm thuần: chạy được cả trình duyệt lẫn Node.

/** Có phải mảnh chọn được không: { id: string, t: string } */
export function laManh(phanTu) {
  return phanTu !== null && typeof phanTu === 'object' &&
    typeof phanTu.id === 'string' && typeof phanTu.t === 'string';
}

/** Trả về Map id → nội dung của mọi mảnh trong văn bản, theo thứ tự xuất hiện. */
export function layCacManh(vanBan) {
  const ketQua = new Map();
  for (const doan of vanBan?.doan ?? []) {
    for (const phanTu of doan) {
      if (laManh(phanTu)) ketQua.set(phanTu.id, phanTu.t);
    }
  }
  return ketQua;
}

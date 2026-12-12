# 🍲 Vua Đầu Bếp Việt Nam - Đại Chiến Ẩm Thực 3D

[![Three.js](https://img.shields.io/badge/Three.js-WebGL%203D-black?style=for-the-badge&logo=three.js)](https://threejs.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white)](https://tailwindcss.com)
[![Offline Zero-CDN](https://img.shields.io/badge/Offline-Zero_CDN-emerald?style=for-the-badge)](#)

Một tựa game cờ bàn chiến thuật ẩm thực 3D (Indochine Collector's Edition) xây dựng theo luật chuẩn **Rival Restaurants**, nơi các đầu bếp tranh tài tại 6 khu chợ đặc sản & Chợ Bến Thành để chạm mốc **20⭐ Danh Tiếng** trước tiên!

---

## 🌟 Tính Năng Nổi Bật

- **Đồ họa 3D Indochine & Hiệu ứng Audio/VFX tổng hợp hoàn toàn offline**: Sử dụng **Three.js r128** cục bộ (không CDN, không phông chữ ngoài), tháp đồng hồ Chợ Bến Thành, sạp chợ 3D chạm trực tiếp, Web Audio nhạc nền ngũ cung (Pentatonic) & SFX.
- **3 Chế Độ Chơi Linh Hoạt**:
  - **Solo (1 Người vs 3 Bot)**: 3 cấp độ AI (*Dễ / Chuẩn / Cao Thủ*) + tự động lưu tiến độ (`localStorage`) + thống kê sự nghiệp & 6 thành tựu.
  - **2 Người Chung Máy (Hot-Seat)**: Đổi lượt trực tiếp cùng thương lượng 2 người.
  - **Chơi Online Realtime 2–8 Người (HPVN)**: Kết nối server authoritative qua cầu nối iframe `hpvn.js` (chỉ bật khi chạy trong HPVN).
- **8 Đầu Bếp × 8 Nhà Hàng Độc Lập**: Tự do ghép cặp Đầu Bếp (kỹ năng riêng) với Nhà Hàng (Đặc sản **+1⭐** & thưởng mốc **3 / 7 / 12⭐**).
- **24 Công Thức Ẩm Thực Việt Nam** (14 Món Cơ Bản + 10 Món Đặc Sản — cân bằng 3 món đặc sản cho mỗi nhà hàng), cùng **Dưa Hấu Long An** (đa năng thay mọi Hoa Quả/Rau Củ) và 5 vật phẩm Huyền Bí (Rượu Nếp Cẩm, Sốt Bí Truyền, Đậu Hũ Hoàng Gia, Sô-cô-la Đặc Sản, Gia Vị Ảo Thuật).
- **10 Sự Kiện Ngày (Daily Events)**: Biến hóa giá chợ, ngày xanh đổ rác miễn phí, lễ hội đặc sản, kiểm tra VSATTP...
- **3 Giai Đoạn Mỗi Ngày**:
  1. **GĐ 1 — Tiền & Chọn Chợ**: Nhận thu nhập nền (`$300` + nâng cấp/kỹ năng), xoay Đĩa Di Chuyển bí mật và mở đồng loạt.
  2. **GĐ 2 — 60s Mua Sắm & Thương Lượng**: Mua Quầy Ngửa, bốc mù Kệ Úp, **Đấu Giá Tranh Mua (Bidding War)** tạm dừng đồng hồ, Đổi Đồ / Đẩy Rác, dùng tối đa 1 Thẻ Hành Động/ngày, ghé Chợ Bến Thành để Đổ Rác / Nâng Cấp / Bán Sô-cô-la.
  3. **GĐ 3 — Nấu Món & Nhập Kệ**: Nấu 1 món/ngày (hoặc 2 món với 🔥 Bếp Đôi), xử lý đồng thời công bằng cuối ngày, chạm **20⭐** thắng ngay (giới hạn tối đa 30 ngày).

---

## 🎮 Chạy Cục Bộ & Kiểm Thử

1. **Chơi Offline**: Mở trực tiếp `index.html` hoặc chạy server tĩnh cục bộ:
   ```bash
   python3 -m http.server 8080
   ```
2. **Đóng gói phát hành (`dist/`)**:
   ```bash
   npm run build
   ```
   Tự động đồng bộ mã băm `?v=<sha256>` cho các script cục bộ và xuất gói gọn nhẹ (chỉ gồm ảnh `.webp`).
3. **Chạy toàn bộ bộ kiểm thử (Node ≥ 22)**:
   ```bash
   npm test
   ```
   Bao gồm:
   - `npm run test:hpvn`: Kiểm tra bảo mật HPVN, zero-CDN, cache-busting `?v=`, CSP, XSS guard và sự tồn tại của 32 ảnh `.webp`.
   - `npm run test:parity`: Đối chiếu tự động 100% thông số giữa `index.html` và `server/vua-dau-bep-data.js`.
   - `npm run test:engine`: Chạy toàn bộ 20 bài unit/regression test của engine multiplayer server.

---

## 📁 Cấu Trúc Thư Mục

```
hpvn/
├── index.html                   # Giao diện chính, HUD, Logic Solo/Hot-Seat & Scene 3D
├── hpvn.js                      # Lớp đồng bộ Online Realtime 2–8 người (HPVN iframe bridge)
├── modules/
│   ├── three-vendor.min.js      # Three.js r128 + OrbitControls tách riêng để cache độc lập
│   └── aaa-3d-vfx.js            # Đồ họa Chợ Bến Thành 3D, VFX 2D, âm thanh Web Audio & Pentatonic
├── images/
│   ├── chefs/                   # 8 chân dung đầu bếp (.webp)
│   └── dishes/                  # 24 hình ảnh món ăn truyền thống (.webp)
├── server/
│   ├── vua-dau-bep-data.js      # Nguồn dữ liệu chuẩn cho server (chợ, món ăn, nhà hàng, đầu bếp)
│   ├── vua-dau-bep-rules.js     # Luật tính giá, nấu món, rác bếp, mốc thưởng & sự kiện ngày
│   ├── vua-dau-bep-bots.js      # AI Bot 3 cấp độ (Dễ / Chuẩn / Cao Thủ) & định giá thương lượng
│   ├── vua-dau-bep-engine.js    # Engine trạng thái authoritative (Đấu giá, Barter, Phase 1–3)
│   └── vua-dau-bep-engine.test.js
├── scripts/
│   ├── build-hpvn.mjs           # Xuất bản dist/ gọn nhẹ + đồng bộ sha256 stamp
│   ├── test-hpvn-core.mjs       # Kiểm thử bảo mật, offline zero-CDN & tài nguyên
│   └── test-parity.mjs          # Kiểm thử đồng bộ 100% dữ liệu Client–Server
└── vercel.json                  # Cấu hình xuất bản tĩnh & Cache-Control / Security Headers
```

---

## 📜 Bản Quyền
Dự án phát triển phục vụ mục đích giải trí và tôn vinh văn hóa ẩm thực Việt Nam.

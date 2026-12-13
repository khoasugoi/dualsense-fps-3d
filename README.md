# DualSense Range 3D

Web game bắn súng góc nhìn thứ nhất (3D FPS) dùng để test đầy đủ chức năng của tay cầm **PS5 DualSense** trực tiếp trên trình duyệt, hỗ trợ chơi **Online 4 người** và **cảm ứng trên điện thoại**.

Chơi trực tiếp tại: https://dualsense-fps-3d.onrender.com/

---

## Tính năng

### 1. Tay cầm PS5 DualSense (WebHID + Gamepad API)
- Hỗ trợ kết nối qua **USB-C** và **Bluetooth** trên trình duyệt Chrome / Edge (PC), có Gamepad API dự phòng.
- **Adaptive Triggers (L2 / R2):** Dùng opcode chuẩn PS5 (`0x05`, `0x21`, `0x25`, `0x26`) cho cảm giác nấc bóp cò trên súng phát một, rung theo nhịp bắn trên súng liên thanh, nhả cò rỗng khi hết đạn. Cò trái L2 để nhẹ hoàn toàn.
- **Dual Haptic Motors:** Tách riêng motor nặng (trái) và motor sắc (phải) theo tiếng súng, nạp đạn, headshot, nổ thùng, tiếp đất và 4 bề mặt sàn khác nhau (`GRAVEL`, `METAL GRATE`, `WATER`, `JUMP PAD`).
- **Lightbar, Player LEDs & Mute LED:** Lightbar đổi màu theo súng và nháy khi bắn/trúng đạn; 5 đèn LED dưới touchpad báo lượng đạn còn lại; đèn Mute nháy khi hết đạn.
- **Gyro Aim 6 trục:** Nghiêng tay cầm để ngắm (bật/tắt bằng D-Pad lên).
- **Haptic Lab:** Nhấn `Options` (hoặc `Tab`) để mở bảng test rung preset, chỉnh tay thông số Adaptive Triggers L2/R2, đổi màu Lightbar và xem thông số cảm biến trực tiếp.

### 2. Vũ khí và chuyển động
- **5 loại súng 3D:** `M9 Tactical`, `VX-47 Carbine`, `M870 Breacher`, `RAIL-X .50`, `VULCAN-9 SMG`.
- Kính ngắm **Red Dot 3D** khi ADS và ống ngắm toàn màn hình cho Sniper.
- Tự động nạp đạn khi hết băng.
- Ấn **`L3`** để bật/tắt chạy nhanh; ấn **`○`** (hoặc `C`) khi đang chạy để **Sliding (Trượt)** kèm rung ma sát mặt sàn và hỗ trợ Slide-Cancel bằng nút nhảy.

### 3. Chơi Online 4 người (WebSocket)
- Tạo hoặc nhập mã phòng (tối đa 4 người/phòng), hỗ trợ copy link mời (`?room=MA_PHONG`).
- Đồng bộ nhân vật 3D, bảng tên, bắn PvP (headshot x2.1 sát thương, killfeed, bảng điểm K/D, hồi sinh sau 3 giây).

### 4. Hỗ trợ điện thoại (Touch UI)
- Tự động bật giao diện cảm ứng khi mở trên điện thoại (hoặc bấm nút `Touch UI` trên thanh công cụ).
- Joystick ảo bên trái (đẩy hết cỡ lên trên để tự động chạy nhanh), vuốt xoay góc nhìn bên phải, cụm nút Bắn / ADS / Nhảy / Trượt / Nạp đạn / Đổi súng.

---

## Điều khiển

### Tay cầm PS5 DualSense
| Nút | Chức năng |
| :--- | :--- |
| `L-Stick` | Di chuyển |
| `L3` | Bật / tắt chạy nhanh (Sprint) |
| `R-Stick` | Xoay góc nhìn |
| `L2` / `R2` | Ngắm ADS / Bắn (Adaptive Trigger) |
| `×` (Cross) | Nhảy / Slide-Cancel |
| `○` (Circle) | Ngồi / Trượt (khi đang chạy) |
| `□` (Square) | Nạp đạn |
| `L1` / `R1` / `△` | Đổi súng |
| `▲` (D-Pad lên) | Bật / tắt Gyro Aim |
| `►` (D-Pad phải) | Làm mới bia & thùng nổ |
| `Options` | Mở Haptic Lab |

### PC (Chuột & Bàn phím)
- `W A S D`: Di chuyển | `Shift`: Chạy nhanh | `C`: Ngồi / Trượt | `Space`: Nhảy
- `Chuột trái / phải`: Bắn / Ngắm ADS | `R`: Nạp đạn | `1–5`: Đổi súng
- `G`: Bật / tắt Gyro | `Tab`: Mở Haptic Lab

---

## Chạy trên máy cá nhân (Local)

Yêu cầu [Node.js](https://nodejs.org/) phiên bản 18 trở lên.

```bash
npm install
npm start
```

Mở trình duyệt tại `http://localhost:8095`. Các thiết bị khác trong cùng mạng Wi-Fi có thể truy cập qua IP LAN của máy chủ ở cổng `8095`.

---

## Cấu trúc thư mục

```text
DualSenseFPS/
├── index.html          # Giao diện chính, HUD, Lobby, Haptic Lab & Touch UI
├── styles.css          # Giao diện & responsive cho PC / Mobile
├── server.js           # Server Node.js + WebSocket (phòng tối đa 4 người)
├── package.json        # Cấu hình npm & dependency (ws)
├── render.yaml         # Cấu hình deploy nhanh lên Render.com
└── js/
    ├── main.js         # Khởi tạo game, HUD, lobby & sự kiện UI
    ├── dualsense.js    # Driver WebHID PS5 (USB 0x02 / BT 0x31), Gamepad API & Web Audio
    ├── game.js         # Engine Three.js 3D, ballistics, Sliding & multiplayer sync
    ├── weapons.js      # 5 vũ khí, profile Adaptive Trigger & model 3D + Red Dot
    ├── network.js      # WebSocket client multiplayer
    └── mobile.js       # Bộ điều khiển cảm ứng cho điện thoại
```

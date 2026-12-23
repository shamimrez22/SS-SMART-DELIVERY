# SS SMART DELIVERY — Publish & WordPress Setup Guide

## 1. Admin Login (Hidden Inside Brand Logo)
- **How to open Admin Panel:**
  - **Desktop:** Double-click the **SS SMART DELIVERY** logo in the header or footer (or press `Ctrl + Shift + A`).
  - **Mobile:** Press and hold the **SS SMART DELIVERY** logo for ~0.7 seconds.
- **Default Credentials:**
  - **Username:** `SHAMIM`
  - **Password:** `321`
- **Change Username & Password anytime:** Inside **Admin Panel → Setting & Verify → Admin Login Credentials**.
- **Change All Links anytime:** Inside **Admin Panel → Setting & Verify → All Links & Social Channels**.

## 2. Publish Live (Node / Full-Stack Hosting)
1. Install dependencies: `npm install`
2. Build production bundle: `npm run build`
3. Start server: `npm start`
4. Optional environment variables (`.env`):
   - `PORT=3000`
   - `GEMINI_API_KEY=...` (only if using AI product copy/support features)
   - `ADMIN_USERNAME=SHAMIM` (initial seed only if `data/admin-auth.json` does not exist)
   - `ADMIN_PASSWORD=...` (initial seed only if `data/admin-auth.json` does not exist)

## 3. Install in WordPress (From GitHub ZIP)
1. Download or clone the repository from GitHub.
2. Run:
   ```bash
   npm install
   npm run build:wp
   ```
   This creates **`ss-smart-delivery-wordpress.zip`** in the project root (or staged folder inside `wp-build/ss-smart-delivery`).
3. Open **WordPress Admin → Plugins → Add New → Upload Plugin**.
4. Upload **`ss-smart-delivery-wordpress.zip`**, click **Install Now**, and **Activate**.
5. Create a Page in WordPress and paste:
   ```text
   [ss_smart_delivery]
   ```
   *(Optional)* Go to **WordPress Admin → SS Smart Delivery** and paste your live hosted backend URL so orders, landing pages, products, and admin authentication sync seamlessly across every device and phone.

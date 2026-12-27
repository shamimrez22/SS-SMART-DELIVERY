# SS SMART DELIVERY — Zero-Step WordPress & Domain Hosting Guide

## 1. WordPress Direct Install (GitHub ZIP diyei!)
1. GitHub থেকে **Code → Download ZIP** করুন (অথবা repo-র `ss-smart-delivery-wordpress.zip` ডাউনলোড করুন)।
2. **WordPress Admin → Plugins → Add New → Upload Plugin**-এ গিয়ে ZIP ফাইলটি সরাসরি আপলোড করুন।
3. **Install Now → Activate** ক্লিক করুন — কোনো build বা code করা লাগবে না!
4. অ্যাক্টিভেট হলেই **`Shop Store`** নামে একটি পেজ অটো তৈরি হয়ে যাবে।
5. **WordPress Admin → Storefront** থেকে চাইলে **1-click**-এ মূল হোমপেজেও (`yourdomain.com`) স্টোর দেখাতে পারবেন, অথবা যেকোনো পেজে `[ss_smart_delivery]` shortcode বসাতে পারবেন।

## 2. Any Domain / cPanel / Hostinger Hosting Direct Upload
1. GitHub থেকে **Download ZIP** করুন।
2. আপনার hosting-এর **`public_html/`** (বা যেকোনো domain/subdomain ফোল্ডারে) ZIP ফাইলটি আপলোড করে **Extract** করুন।
3. ব্যস, হয়ে গেল! **`index.php` + `.htaccess` + `app/`** সরাসরি আপনার ওয়েবসাইট চালু করে দেবে — `npm install` বা `npm run build` কিছু করতে হবে না।
4. Vercel / Netlify / Cloudflare Pages-এ repo কানেক্ট করলেও আগের মতোই অটো ডিপ্লয় হবে।

## 3. Admin Panel Login
- **Desktop:** হেডার/ফুটারের লোগোতে ক্লিক করুন (অথবা `Ctrl + Shift + A`)।
- **Mobile:** লোগোতে ট্যাপ করুন।
- **Note:** Repo-তেই `app/` এবং `ss-smart-delivery-wordpress.zip` আগে থেকেই ready build করা আছে (নতুন পরিবর্তনের পর rebuild করতে চাইলে `npm run build:wp` চালিয়ে push করুন)।

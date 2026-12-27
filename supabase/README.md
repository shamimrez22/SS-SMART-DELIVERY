# Supabase Free Setup & Auto Keep-Alive Guide

এই অ্যাপটি এখন **শুধু Supabase (Free PostgreSQL)** এবং **Firebase Auth** লগইনের জন্য প্রস্তুত। কোনো Cloud SQL লাগবে না। আপনার ওয়েবসাইট ৭ দিন বন্ধ থাকলেও যেন Supabase নিজে থেকে পজ না হয়, নিচের ৩টি ধাপ অনুসরণ করুন:

1. **Supabase টেবিল তৈরি করুন (একবারই করতে হবে):**
   - [supabase.com](https://supabase.com) এ ফ্রি অ্যাকাউন্ট ও প্রজেক্ট খুলুন।
   - বাম পাশ থেকে **SQL Editor -> New query** এ গিয়ে `supabase/schema.sql` ফাইলের পুরো লেখাটি পেস্ট করে **Run** চাপুন।
   - এতে প্রোডাক্ট, ক্যাটাগরি, অর্ডার, কুপন, ল্যান্ডিং পেজ, ব্যানার, পেমেন্ট মেসেজ, সেটিংস এবং `keepalive_pings` টেবিল নিরাপদ RLS পলিসিসহ তৈরি হয়ে যাবে।

2. **কানেকশন ভ্যারিয়েবল (Server Secrets) যোগ করুন:**
   - Supabase **Project Settings -> API** থেকে **Project URL**, **anon / publishable key**, এবং **service_role / secret key** কপি করুন।
   - AI Studio **Secrets** (বা আপনার হোস্টিংয়ের সার্ভার Environment Variables) এ নিচের ৩টি নাম সেট করুন:
     - `SUPABASE_URL`
     - `SUPABASE_ANON_KEY`
     - `SUPABASE_SERVICE_ROLE_KEY` *(অ্যাডমিন প্যানেল থেকে প্রোডাক্ট/অর্ডার/পেমেন্ট মেসেজ পড়া ও সেভ করার জন্য — শুধু সার্ভারেই নিরাপদে থাকবে)*
   - *(নিরাপত্তার জন্য কখনোই `service_role` সিক্রেট কী ফ্রন্টএন্ড কোডে বা GitHub-এ দেবেন না।)*

3. **৭ দিনে অটো পজ বন্ধ করার অটো Keep-Alive:**
   - অ্যাপের সার্ভার চালু থাকলে নিজে থেকেই প্রতি **৭২ ঘণ্টা (৩ দিন)** পরপর Supabase-এ নিরাপদ `keepalive_pings` পিং পাঠাবে।
   - সার্ভার যদি স্লিপ/বন্ধও থাকে তবুও নিশ্চিন্ত থাকতে ফ্রি [cron-job.org](https://cron-job.org) অথবা [uptimerobot.com](https://uptimerobot.com) এ গিয়ে প্রতি **৩ দিনে একবার** নিচের লিংকে `GET` রিকোয়েস্ট সেট করুন:
     `https://<apnar-domain>/api/supabase/keepalive`
   - এতে ওয়েবসাইটে কোনো ভিজিটর না এলেও আপনার ফ্রি Supabase প্রজেক্ট অটো পজ হবে না।

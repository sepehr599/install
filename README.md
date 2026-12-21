# FlowMeter Mission Manager – v2

نسخه عملیاتی مدیریت مأموریت‌های نصب فلومتر التراسونیک.

## تغییرات این نسخه
- کلیک روی نام چاه در جزئیات مأموریت و ورود مستقیم به صفحه چاه
- تقویم شمسی برای تاریخ‌های مأموریت و نصب/بازدید، با ذخیره تاریخ استاندارد میلادی در دیتابیس
- اصلاح چرخه عمر نقشه Leaflet و جلوگیری از ماندگاری بصری نقشه روی صفحات دیگر
- نمایش Marker واقعی و جلوگیری از تغییر مختصات در حالت مشاهده
- GPS و جابه‌جایی Marker فقط در فرم ثبت/ویرایش
- انتخاب عکس نصب از گالری یا دوربین
- جلوگیری از ساخت نصب اولیه تکراری؛ ثبت مجدد نصب اولیه همان رکورد را به‌روزرسانی می‌کند
- نمایش واقعی توضیحات، عکس‌ها و ویس‌های هر نصب/بازدید
- چک‌باکس «نیازمند پیگیری و مراجعه مجدد»
- کارت‌های داشبورد قابل کلیک
- حذف بخش عمومی «رسیدها و فایل‌های مأموریت»
- غذا: یک مبلغ + عکس رسید/فاکتور
- رفت‌وآمد: مسیرهای متعدد با مبلغ + عکس‌های رفت‌وآمد
- سایر هزینه‌ها: عنوان + مبلغ تکرارشونده + عکس‌ها
- حفظ ساختار بدون Login و بدون RLS مطابق نیاز پروژه

## Supabase migration
اگر دیتابیس نسخه قبلی را قبلاً ساخته‌ای، فقط این فایل را یک بار در SQL Editor اجرا کن:

`supabase-migration-v3.sql`

فایل `supabase-schema.sql` برای نصب تازه است و نباید روی دیتابیس دارای داده دوباره اجرا شود.

## GitHub Pages
فایل‌های پروژه را در ریشه Repository قرار بده و `.github/workflows/deploy.yml` را نگه دار.
`node_modules` را آپلود نکن؛ GitHub Actions خودش وابستگی‌ها را با `npm install` نصب می‌کند.

## تغییرات نسخه 3.6
- کیفیت سیگنال در فرم جدید به‌صورت پیش‌فرض 100% است.
- ثبت نوع خروجی چاه: 4 تا 20 mA، Modbus یا فعلاً معلوم نیست.
- ثبت وضعیت خروجی: تابلو نداشت، تابلو آمد ولی نصب نشد، به تابلو وصل شد اسکادا چک نشد، تابلو و اسکادا تأیید.
- در حالت 4 تا 20 mA، مقدار متناظر 4 mA و 20 mA جداگانه ثبت می‌شود و مقدار 4 mA پیش‌فرض صفر است.
- مقادیر خروجی در «آخرین وضعیت فنی» و خروجی CSV چاه‌ها نمایش داده می‌شوند.
- کلیک روی Marker هر چاه در نقشه مستقیماً صفحه اطلاعات همان چاه را باز می‌کند.
- برای هر مورد در تاریخچه نصب و بازدید، ویرایش و حذف مستقل اضافه شده است.
- توضیحات، عکس‌ها و ویس‌های مراجعه مجدد از نصب اولیه جدا نگه داشته می‌شوند.
- بخش مقایسه در خود کارت آخرین مراجعه نمایش داده می‌شود.

## Supabase migration v8
پس از استفاده از نسخه‌های قبلی، فایل `supabase-migration-v8.sql` را یک بار در Supabase > SQL Editor اجرا کنید.


## Sensor serial catalogue and dt/length fields
- Snapshot forms now support searching the supplied sensor serial catalogue by entering any part of the numeric serial suffix.
- Manual sensor serial entry remains available; the TM prefix is added automatically.
- Selecting a catalogue sensor fills and saves dt (ns) and sensor length (m), shown in the latest technical status.
- For existing database installations, run `supabase-migration-v9.sql` once in Supabase > SQL Editor.
- Source-data note: TM00041214 occurs twice in the supplied table with dt values 0.2 and 1.5 ns. The first row (0.2 ns) is used and a warning is shown in the app.


### Sensor catalogue update (December 2026)
- The searchable sensor list now contains 73 unique serial numbers.
- 18 additional sensors were added from the latest supplied table.
- Length is intentionally left unspecified for sensors whose length column was blank in the supplied data; the UI displays that it was not provided.

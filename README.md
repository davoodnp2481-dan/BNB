# BNB Liquidation Lab

ابزار تحلیلی **فقط‌خواندنی + شبیه‌سازی** برای شناسایی فرصت‌های تصفیه (Liquidation) در **Venus Core Pool** روی **BNB Smart Chain (Chain ID 56)**.
هیچ تراکنشی ارسال نمی‌شود، هیچ کلید خصوصی/Seed Phrase لازم نیست و هیچ تضمینی درباره سودآوری وجود ندارد.

## معماری
| ماژول | وظیفه |
|---|---|
| `src/blockchain` | اتصال RPC (چند URL، Retry، Rate-limit) و ABIها |
| `src/scanner` | کشف بازارها از Comptroller، جمع‌آوری وام‌گیرنده‌ها از رویداد `Borrow`، خواندن موقعیت‌ها (همه با یک بلاک ثابت) |
| `src/oracle` | خواندن قیمت از `Comptroller.oracle()` و اعتبارسنجی (صفر/خطا/قدیمی) |
| `src/analyzer` | محاسبات BigInt: ارزش وثیقه/بدهی، Health Factor، Close Factor، سقف تصفیه |
| `src/simulator` | شبیه‌سازی Flash Loan (بدون وام واقعی) و محاسبه سود ناخالص/خالص |
| `src/risk` | سطح ریسک + دلیل برای هر فرصت |
| `src/database` | SQLite (جداول accounts, markets, collateral_positions, debt_positions, prices, liquidation_candidates, simulation_results, historical_snapshots, system_logs) |
| `src/dashboard` | داشبورد وب (HTML ایستا + `data.json` واقعی از دیتابیس) |

### اصل «بدون حدس»
* فقط دو آدرس رسمی در کد استفاده می‌شود: **Comptroller** (`0xfD36E2c2a6789Db23113685031d7F16329158384`) و **vBNB** (`0xA07c5b74C9B40447a954e1466938b865b6BBea36`). بقیه (vTokenها، Oracle، پارامترها) از روی زنجیره کشف می‌شوند. فهرست و منابع در `config/venus-contracts.json`.
* VenusLens عمداً استفاده نشده (منابع مستندات روی آدرس آن هم‌نظر نیستند). اگر خواستید اضافه کنید، آدرس را از https://docs.venus.io/deployed-contracts بردارید.
* تشخیص تصفیه‌پذیری از `Comptroller.getAccountLiquidity` (مرجع) انجام می‌شود و محاسبه محلی فقط برای تطبیق است؛ اختلاف = ریسک «high».
* مقدار seize و پاداش از `Comptroller.liquidateCalculateSeizeTokens` گرفته می‌شود، نه از فرمول فرضی.

### محدودیت‌ها (گزارش صادقانه)
* **اوراکل**: Venus ResilientOracle زمان به‌روزرسانی را مستقیم نمی‌دهد؛ قیمت صفر/خطا = نامعتبر و قیمتِ قدیمی‌تر از `maxPriceAgeSec` (سن خواندن) رد می‌شود.
* **Flash Loan**: Core Pool Flash Loan بومی ندارد. بدون تنظیم `flashLoanProviders` در `config/default.json`، امکان‌سنجی «نامشخص» و کارمزد «فرض‌شده» (با برچسب) است.
* **کارمزد swap، لغزش و گس** فرض‌های تنظیمی (`config/default.json → simulation`) هستند و در نتیجه هر فرصت با برچسب `assumptions` ثبت می‌شوند. اگر داده‌ای در دسترس نباشد سود خالص «نامشخص» می‌شود.
* **کشف حساب‌ها**: از رویدادهای Borrow به‌صورت تدریجی (`lookbackBlocks`, `maxBlocksPerRun`). برای پوشش کامل تاریخی به RPC قوی‌تر نیاز است (BSC_RPC_URL).
* این کد در محیط ساخت بدون اینترنت نوشته شد: منطق محاسباتی تست شده، ولی اتصال زنده و `npm run typecheck` اولین بار روی GitHub Actions اجرا می‌شود.

## راه‌اندازی
1. در GitHub: `Settings → Secrets and variables → Actions → New secret` با نام `BSC_RPC_URL` (می‌توانید چند URL را با کاما بگذارید). اگر ندهید RPC عمومی پیش‌فرض استفاده می‌شود (کند/محدود).
2. `Settings → Actions → General → Workflow permissions → Read and write permissions`.
3. Actions → **test** را اجرا کنید، سپس **scan** و بعد **report**.
4. داشبورد: `Settings → Pages → Source: Deploy from a branch → Branch: data, پوشه /docs`.

## اجرای محلی (روی کامپیوتر؛ در Termux لازم نیست)
```bash
npm install
BSC_RPC_URL="https://..." npm run verify:addresses
BSC_RPC_URL="https://..." npm run scan
npm run report        # خروجی: dashboard-out/
npm test
```

## Workflowها
* `scan.yml` هر ۳۰ دقیقه/دستی؛ دیتابیس از شاخه `data` بازیابی و بعد ذخیره می‌شود.
* `test.yml` روی هر push؛ typecheck + تست‌ها (+ تست زنده RPC اگر secret موجود باشد).
* `report.yml` ساخت داشبورد و آرتیفکت.
* هر سه از `concurrency` استفاده می‌کنند تا اجرای هم‌زمان متداخل نشود.

## امنیت
بدون کلید خصوصی، بدون ارسال تراکنش، بدون برداشت/انتقال؛ RPC فقط از Secret؛ آدرس‌ها و ورودی‌ها اعتبارسنجی می‌شوند؛ داده نمایشی وجود ندارد (داشبورد خالی = هنوز اسکنی اجرا نشده).

## حالت سایه (Shadow mode)
برای هر فرصت غیر «غبار»، ابزار با `eth_call` از Comptroller می‌پرسد: `liquidateBorrowAllowed(...)` با آدرس قرارداد Liquidator رسمی. کد `0` یعنی پروتکل همین حالا آن تصفیه را مجاز می‌داند؛ کد دیگر یعنی رد. هیچ تراکنشی ارسال نمی‌شود و هیچ کلیدی لازم نیست.
محدودیت: این بررسی فقط «مجاز بودن» را می‌سنجد؛ سود، swap، Flash Loan و فرمول دقیق سهم خزانه با آن تأیید نمی‌شوند.

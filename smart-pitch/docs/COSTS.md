# עלויות ומכסות

נבדק בתיעוד הרשמי ב-24.12.2026. יש לאמת שוב ביום הפריסה. **עלות עד כה: 0.** סביבת הסקירה לא הפעילה שום שירות בתשלום.

| שירות | מכסה חינמית | הצריכה שלנו (הערכה) |
|---|---|---|
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) | 100,000 בקשות ביום, 10ms מעבד לבקשה | כ-17 בקשות לשיר מלא |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) | 100,000 שורות כתיבה ו-5 מיליון קריאה ביום, [500MB למסד](https://developers.cloudflare.com/d1/platform/limits/) | כ-40 שורות כתיבה לשיר מלא, כלומר כ-2,500 שירים מלאים ביום |
| [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) | כ-100GB תעבורה בחודש (מגבלה רכה), אתר עד 1GB | כ-14MB לשיר, כלומר כ-7,000 השמעות מלאות בחודש |
| [Cloudflare Access](https://www.cloudflare.com/sase/products/access/) (לא חובה) | עד 50 משתמשים | משתמש אחד. [ייתכן שיידרש כרטיס אשראי](https://www.cloudflare.com/zero-trust/trial/) |

- **המגבלה הראשונה שתורגש היא הווידאו, לא האנליטיקס.** אם ההאזנות יגדלו, כדאי לבחון אחסון נפרד לסרטונים. זה דורש אישור נפרד.
- **חריגה מהמכסה ב-D1** גורמת לשאילתות [להיכשל עד חצות UTC](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/). הנגן ממשיך לנגן מהקטלוג המקומי, והמדידה נעצרת.
- **זמן המעבד בענן נמדד:** חציון 1.3ms, אחוזון 99 של 6.7ms, מתחת למגבלת 10ms.

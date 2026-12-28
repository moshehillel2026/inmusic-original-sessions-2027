<div dir="rtl">

# InMusic Studio | Private Artist Rehearsal Player

סביבת אימונים פרטית לזמרי הסטודיו. שלב ראשון: אבטיפוס על «אני יכול לבחור».

**המאגר הזה ציבורי.** הקוד בלבד נשמר כאן. התמלול, הפלייבקים, הסיסמה והתוצרים הבנויים נמצאים ב-`private/` וב-`dist/`, ש-git מתעלם מהם. אין להוסיף אותם ל-commit.

## מיפוי

| רכיב | מקור | מה נעשה |
|---|---|---|
| ליבת הניגון | הנגן העצמאי, `smart-pitch/player/` בענף `claude/smart-pitch-analytics-v1.1` | הועתקה והותאמה, ללא אנליטיקה. המקור לא שונה |
| סנכרון המילים | `rehearsal.js` ו-`visual.js` של מערכת התמלול V0.7.0 | אותם כללי תזמון, גלילה ותיקון סטייה. המערכת לא שונתה |
| המילים והזמנים | התמלול המאושר, גרסה 14 | ייבוא בלבד, ללא תמלול מחדש |
| הנגן הציבורי | `index.html` ו-`player-v2.js` בשורש המאגר | לא בשימוש ולא שונה |

## הכנה

נדרשים Node 22 ומעלה, ו-ffmpeg (כולל ffprobe). לתוך `rehearsal/private/` מעתיקים את `library.json` ואת קובץ התמלול של כל שיר. הם נמסרים בנפרד ולא דרך המאגר.

בכל שיר ב-`library.json`:

- `transcript`: קובץ ה-JSON מהייצוא המאושר של מערכת התמלול, או `null`.
- `playback`: קובץ הפלייבק, או `null`. אורכו חייב להתאים להקלטה (סטייה של עד 0.25 שניות).

הבנייה נעצרת אם הסרטון לא נוצר מאותה הקלטה ומאותה גרסת תמלול.

</div>

```bash
node build.mjs
```

```bash
node build.mjs --cloud
```

<div dir="rtl">

הפקודה הראשונה יוצרת את `dist/InMusic-Rehearsal.html`, קובץ יחיד שעובד גם ללא אינטרנט. השנייה יוצרת את `dist/cloud/` לפריסה.

## פריסה לענן פרטי

היעד הוא Worker נפרד בשם `inmusic-rehearsal` עם Static Assets, ומסד D1 קטן באותו שם לסדר השירים. כל הקבצים, כולל השירים והמילים, מוגשים רק אחרי הזנת סיסמה.

1. ב-Cloudflare יוצרים API Token לחשבון הקיים, עם ההרשאות: Workers Scripts – Edit, D1 – Edit, Account Settings – Read.
2. מגדירים אותו במשתנה הסביבה `CLOUDFLARE_API_TOKEN` במחשב שממנו פורסים. אין לשמור אותו במאגר.
3. בונים עם `--cloud` ומריצים:

</div>

```bash
node cloud/deploy.mjs
```

<div dir="rtl">

הסקריפט מדפיס את הכתובת, שצפויה להיות `https://inmusic-rehearsal.buycity2014.workers.dev`, ומשווה את שאר ה-Workers ומסדי הנתונים לפני ואחרי. הסיסמה נוצרת אקראית ונשמרת ב-`private/cloud.json`. להחלפתה מוסיפים `--new-password`.

**עלות:** יש לוודא לפני הפריסה שהחשבון במסלול Workers Free. הסקריפט אינו משנה מסלול ואינו מפעיל שירות בתשלום.

### מגבלה: פריסה מסביבת Claude Code בענן

הפריסה נוסתה ב-28.12.2026 ונחסמה. ה-proxy של הסביבה מחליף את כותרת ההזדהות בכל פנייה ל-`api.cloudflare.com` באסימון החשבון. העלאת Static Assets דורשת אסימון העלאה זמני באותה כותרת, ולכן Cloudflare מחזיר:

</div>

```
POST /accounts/…/workers/assets/upload?base64=true -> 401 Unauthorized
```

<div dir="rtl">

ההרשאה הקיימת גם אינה כוללת KV או R2. לכן פורסים ממחשב רגיל, או מסביבה שבה האסימון מגיע ישירות ל-wrangler.

## בדיקות

נדרש Playwright. אין להריץ את `order.mjs` במקביל ל-`acceptance.mjs` מול אותה כתובת: הראשון משנה זמנית את סדר השירים של הזמר (ומחזיר אותו בסיום), והשני מצפה ש«אני יכול לבחור» יהיה ראשון. לבדיקת הענן מגדירים את הסיסמה ב-`REHEARSAL_PASSWORD`.

</div>

```bash
node tests/acceptance.mjs dist/InMusic-Rehearsal.html desktop laptop tablet mobile landscape
```

```bash
node tests/acceptance.mjs https://inmusic-rehearsal.buycity2014.workers.dev/ laptop tablet
```

```bash
node tests/layout.mjs
```

```bash
node tests/order.mjs https://inmusic-rehearsal.buycity2014.workers.dev/
```

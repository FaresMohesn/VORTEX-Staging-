# VORTEX Staging Admin

لوحة إدارة تجريبية مستقلة عن الإنتاج.

## نشر الواجهة

1. افتح **Settings → Pages** في هذا المستودع.
2. من **Build and deployment** اختر **Deploy from a branch**.
3. اختر الفرع **main** والمجلد **/docs** ثم اضغط **Save**.
4. انتظر ظهور حالة النشر الناجح في صفحة Pages.

الرابط المتوقع بعد تفعيل GitHub Pages:
https://faresmohesn.github.io/VORTEX-Staging-/

ملف الجذر `index.html` يوجّه إلى النسخة الأحدث داخل `docs/` في حالة اختيار جذر المستودع كمصدر للنشر.

## حدود الأمان

- هذا المستودع وSupabase project المسمى `VORTEX-Staging` للاختبار فقط.
- لا تضع بيانات إنتاج أو مفاتيح Service Role أو أسرارًا في المستودع.
- لا توصل هذه الواجهة بقاعدة الإنتاج.

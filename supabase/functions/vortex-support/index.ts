import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const PAGE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#090b12"><title>مركز دعم VORTEX</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at 50% 0,#251746 0,#0a0c14 48%);color:#f4f5fb;font:15px Tahoma,Arial,sans-serif;display:grid;place-items:center;padding:22px}.wrap{width:min(100%,680px)}.brand{font-weight:900;letter-spacing:3px;color:#b89aff;margin:0 0 14px 4px}.card{background:#121622eF;border:1px solid #343449;border-radius:24px;padding:28px;box-shadow:0 24px 90px #0008}h1{font-size:27px;margin:0 0 9px}.muted{color:#a7aec1;line-height:1.8;margin:0 0 22px}.field{margin:15px 0}.field label{display:block;color:#d9dced;margin-bottom:8px}.field input,.field select,.field textarea{width:100%;border:1px solid #373d50;border-radius:13px;background:#0a0d16;color:#fff;padding:14px;font:inherit;outline:none}.field input:focus,.field select:focus,.field textarea:focus{border-color:#a78bfa;box-shadow:0 0 0 3px #a78bfa22}.field textarea{min-height:160px;resize:vertical}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}button{width:100%;border:0;border-radius:13px;background:linear-gradient(120deg,#8b5cf6,#6840c7);color:white;font:inherit;font-weight:800;padding:15px;cursor:pointer}button:disabled{opacity:.6;cursor:wait}.msg{display:none;margin-top:16px;padding:14px;border-radius:13px;line-height:1.8}.ok{display:block;background:#12352c;color:#b5f5d7}.bad{display:block;background:#421f2a;color:#fecdd3}.trap{position:absolute;left:-10000px;opacity:0}.foot{font-size:12px;color:#778096;text-align:center;margin-top:18px}@media(max-width:520px){.card{padding:20px}h1{font-size:23px}.grid{grid-template-columns:1fr}}
</style></head>
<body><main class="wrap"><div class="brand">VORTEX</div><section class="card">
<h1>مركز الدعم والمساعدة</h1><p class="muted">اكتب تفاصيل طلبك، وفريق VORTEX هيستلمه برقم متابعة. اختار النوع المناسب، وماترسلش كلمة مرور أو رمز دخول.</p>
<form id="f">
<div class="field"><label for="category">نوع الطلب</label><select id="category" required><option value="support">طلب مساعدة</option><option value="complaint">شكوى</option><option value="bug">مشكلة فنية</option><option value="report">تقرير</option><option value="suggestion">اقتراح</option></select></div>
<div class="field"><label for="subject">عنوان الطلب</label><input id="subject" maxlength="140" required placeholder="مثال: VORTEX بيقفل عند بدء الفحص"></div>
<div class="grid"><div class="field"><label for="email">البريد الإلكتروني (اختياري)</label><input id="email" type="email" maxlength="180" placeholder="name@example.com"></div><div class="field"><label for="phone">واتساب (اختياري)</label><input id="phone" type="tel" maxlength="24" placeholder="+201xxxxxxxxx"></div></div>
<div class="field"><label for="body">تفاصيل الطلب</label><textarea id="body" minlength="10" maxlength="6000" required placeholder="اشرح المشكلة والخطوات اللي حصلت قبلها..."></textarea></div>
<div class="trap" aria-hidden="true"><label for="website">اترك هذا الحقل فارغًا</label><input id="website" tabindex="-1" autocomplete="off"></div>
<button id="send">إرسال طلب الدعم</button><div id="msg" class="msg" role="status" aria-live="polite"></div></form></section>
<section class="card" style="margin-top:18px">
<h2 style="margin:0 0 8px">متابعة تذكرة موجودة</h2><p class="muted">اكتب رقم التذكرة ورمز المتابعة السري اللي ظهر لك بعد الإرسال، عشان تشوف الردود وترد على فريق الدعم.</p>
<div class="grid"><div class="field"><label for="trackId">رقم التذكرة</label><input id="trackId" inputmode="numeric" placeholder="مثال: 125"></div><div class="field"><label for="trackToken">رمز المتابعة السري</label><input id="trackToken" maxlength="64" autocomplete="off" placeholder="64 حرفًا ورقمًا"></div></div>
<button id="loadTicket" type="button">عرض التذكرة والردود</button><div id="trackResult" class="msg" role="status" aria-live="polite"></div>
<div id="replyPanel" hidden><div id="ticketThread" style="margin-top:16px"></div><div class="field"><label for="followReply">ردك على الدعم</label><textarea id="followReply" minlength="2" maxlength="6000" placeholder="اكتب أي تفاصيل إضافية..."></textarea></div><button id="sendReply" type="button">إرسال الرد</button></div>
</section>
<div class="foot">VORTEX Support · احتفظ برمز المتابعة السري، ولا تشارك بيانات تسجيل الدخول.</div>VORTEX Support · حماية ضد الرسائل الآلية · لا تشارك بيانات تسجيل الدخول.</div></main>
<script>
"use strict";
const f=document.getElementById("f"),btn=document.getElementById("send"),msg=document.getElementById("msg"),$=id=>document.getElementById(id);
f.addEventListener("submit",async e=>{
 e.preventDefault();if(!f.reportValidity())return;
 btn.disabled=true;btn.textContent="جارٍ إرسال الطلب...";msg.className="msg";msg.textContent="";
 try{
  const response=await fetch("/functions/v1/vortex-admin",{method:"POST",headers:{"Content-Type":"application/json","apikey":"sb_publishable_hHVXoKrLeug-UeQ3-cpgGg_mptz17MN"},body:JSON.stringify({action:"tickets.create",category:$("category").value,subject:$("subject").value.trim(),requester:$("email").value.trim().toLowerCase(),whatsapp:$("phone").value.trim(),body:$("body").value.trim(),website:$("website").value})});
  let data={};try{data=await response.json()}catch{}
  if(!response.ok)throw new Error(data.message||"تعذر إرسال الطلب");
  msg.className="msg ok";msg.textContent="تم استلام طلبك بنجاح. رقم التذكرة: #"+data.ticket_id+"\nرمز المتابعة السري: "+data.access_token+"\nاحتفظ بالرمز؛ لن نعرضه مرة أخرى بعد مغادرة الصفحة.";
  $("trackId").value=String(data.ticket_id);$("trackToken").value=data.access_token;
  f.reset();
 }catch(err){msg.className="msg bad";msg.textContent=err.message||"حدث خطأ. حاول مرة أخرى بعد قليل."}
 finally{btn.disabled=false;btn.textContent="إرسال طلب الدعم"}
});

const tracker=$("trackResult"),thread=$("ticketThread"),replyPanel=$("replyPanel");
const escapeHtml=s=>String(s??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
let currentTicket=null;
async function ticketApi(payload){
 const response=await fetch("/functions/v1/vortex-admin",{method:"POST",headers:{"Content-Type":"application/json","apikey":"sb_publishable_hHVXoKrLeug-UeQ3-cpgGg_mptz17MN"},body:JSON.stringify(payload)});
 let data={};try{data=await response.json()}catch{}
 if(!response.ok)throw new Error(data.message||"تعذر الاتصال بمركز الدعم");
 return data;
}
function renderTicket(data){
 const t=data.ticket;
 const categories={support:"طلب مساعدة",complaint:"شكوى",bug:"مشكلة فنية",report:"تقرير",suggestion:"اقتراح"};
 const statuses={open:"مفتوحة",in_progress:"قيد العمل",resolved:"تم الحل",closed:"مغلقة"};
 thread.innerHTML='<div class="field"><b>#'+t.id+' · '+escapeHtml(categories[t.category]||t.category)+'</b><p class="muted">'+escapeHtml(t.subject)+'</p><span class="msg ok">'+escapeHtml(statuses[t.status]||t.status)+'</span></div>'+
  '<div style="white-space:pre-wrap;background:#0a0d16;border:1px solid #373d50;border-radius:12px;padding:14px;line-height:1.8">'+escapeHtml(t.message)+'</div>'+
  (data.replies||[]).map(r=>'<div class="field" style="border:1px solid #373d50;border-radius:12px;padding:13px;background:#0a0d16"><b>'+(r.author_type==="admin"?"فريق VORTEX":"أنت")+'</b><small class="muted"> · '+escapeHtml(new Date(r.created_at).toLocaleString("ar-EG"))+'</small><p style="white-space:pre-wrap;line-height:1.8;margin-bottom:0">'+escapeHtml(r.message)+'</p></div>').join("")+
  (!data.replies?.length?'<p class="muted">لسه مفيش ردود على التذكرة.</p>':"");
 replyPanel.hidden=false;
}
async function loadTicket(){
 const ticket_id=Number($("trackId").value),access_token=$("trackToken").value.trim().toLowerCase();
 if(!Number.isSafeInteger(ticket_id)||ticket_id<1||!/^[a-f0-9]{64}$/.test(access_token)){tracker.className="msg bad";tracker.textContent="أدخل رقم التذكرة ورمز المتابعة الصحيح.";return}
 const b=$("loadTicket");b.disabled=true;b.textContent="جارٍ تحميل التذكرة...";tracker.className="msg";tracker.textContent="";
 try{const data=await ticketApi({action:"tickets.public.get",ticket_id,access_token});currentTicket={ticket_id,access_token};renderTicket(data);tracker.className="msg ok";tracker.textContent="تم تحميل التذكرة والردود."}
 catch(err){replyPanel.hidden=true;tracker.className="msg bad";tracker.textContent=err.message}
 finally{b.disabled=false;b.textContent="عرض التذكرة والردود"}
}
$("loadTicket").addEventListener("click",loadTicket);
$("sendReply").addEventListener("click",async()=>{
 if(!currentTicket)return;
 const message=$("followReply").value.trim();if(message.length<2){tracker.className="msg bad";tracker.textContent="اكتب ردًا قبل الإرسال.";return}
 const b=$("sendReply");b.disabled=true;b.textContent="جارٍ إرسال الرد...";
 try{await ticketApi({action:"tickets.public.reply",...currentTicket,message});$("followReply").value="";await loadTicket();tracker.className="msg ok";tracker.textContent="تم إرسال ردك بنجاح."}
 catch(err){tracker.className="msg bad";tracker.textContent=err.message}
 finally{b.disabled=false;b.textContent="إرسال الرد"}
});
</script></body></html>`;

Deno.serve((req: Request) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  };
  return new Response(req.method === "HEAD" ? null : PAGE, { status: 200, headers });
});
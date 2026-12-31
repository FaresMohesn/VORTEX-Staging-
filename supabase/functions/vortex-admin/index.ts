import { createClient } from "npm:@supabase/supabase-js@2";
const ORIGINS = new Set(["https://faresmohesn.github.io","https://mokaoneuwozufakrcjnp.supabase.co"]);
const cors = (origin:string) => ({
 "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
 "Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
 "Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"
});
const out=(body:unknown,status:number,origin:string)=>new Response(JSON.stringify(body),{status,headers:cors(origin)});
async function readJsonLimited(req: Request, maxBytes = 32768): Promise<any> {
 const contentType=(req.headers.get("content-type")??"").toLowerCase();
 if(!/^application\/json(?:\s*;|$)/i.test(contentType))throw new Error("json_content_type_required");
 const declared=Number(req.headers.get("content-length")??"0");
 if(Number.isFinite(declared)&&declared>maxBytes)throw new RangeError("payload_too_large");
 if(!req.body)throw new SyntaxError("empty_json_body");
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;
   if(total>maxBytes){await reader.cancel();throw new RangeError("payload_too_large");}
   chunks.push(value);
  }
 }finally{try{reader.releaseLock();}catch{}}
 const bytes=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}
const OWNER_ID="703a8d69-f284-4b4b-9ce5-6a0028fae2c0";
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")??"";
 if(req.method==="OPTIONS") return ORIGINS.has(origin)?new Response(null,{status:204,headers:cors(origin)}):new Response("Origin not allowed",{status:403});
 if(req.method!=="POST"||!ORIGINS.has(origin)) return out({message:"Origin or method not allowed"},403,ORIGINS.has(origin)?origin:"null");
 const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")??""))return out({message:"Content-Type must be application/json"},415,origin);
 let body:any;try{body=await readJsonLimited(req)}catch(error){
  if(error instanceof RangeError)return out({message:"حجم الطلب أكبر من المسموح"},413,origin);
  if(error instanceof Error&&error.message==="json_content_type_required")return out({message:"Content-Type must be application/json"},415,origin);
  return out({message:"بيانات الطلب غير صالحة"},400,origin);
 }
 const action=String(body.action??"");
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 if(action==="tickets.create"){
  // Public intake: one-time secret tracker token, stored only as SHA-256 hash.
  if(String(body.website??"").trim())return out({ok:true},200,origin);
  const category=String(body.category??"support").trim();
  const subject=String(body.subject??"").trim().slice(0,140);
  const message=String(body.body??body.message??"").trim().slice(0,6000);
  const requester=String(body.requester??"").trim().toLowerCase().slice(0,180);
  const whatsapp=String(body.whatsapp??"").replace(/[^+0-9]/g,"").slice(0,24);
  if(!["support","complaint","suggestion","report","bug"].includes(category))return out({message:"نوع الطلب غير صالح"},400,origin);
  if(subject.length<4||message.length<10)return out({message:"اكتب عنوانًا واضحًا وتفاصيل لا تقل عن 10 أحرف."},400,origin);
  if(requester&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requester))return out({message:"البريد الإلكتروني غير صالح."},400,origin);
  const ip=(req.headers.get("cf-connecting-ip")||"").trim().slice(0,64)||"unknown";
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("vortex-support-ip-v2|"+ip));
  const fingerprint=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
  const tokenBytes=crypto.getRandomValues(new Uint8Array(32));
  const accessToken=Array.from(tokenBytes,x=>x.toString(16).padStart(2,"0")).join("");
  const tokenDigest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(accessToken));
  const tokenHash=Array.from(new Uint8Array(tokenDigest),x=>x.toString(16).padStart(2,"0")).join("");
  const {data,error}=await db.rpc("create_vortex_public_ticket",{
   p_fingerprint:fingerprint,p_category:category,p_subject:subject,p_message:message,
   p_requester:requester||null,p_whatsapp:whatsapp||null,p_token_hash:tokenHash
  });
  if(error){const detail=[error.message,error.details,error.hint,error.code].filter(Boolean).join(" ");if(detail.includes("rate_limited"))return out({message:"وصلت للحد المؤقت لإرسال الطلبات. جرّب بعد قليل."},429,origin);console.error("public ticket intake rejected",detail.slice(0,180));return out({message:"تعذر استلام التذكرة. راجع البيانات وحاول مرة أخرى."},400,origin);}
  return out({ok:true,ticket_id:data,access_token:accessToken},201,origin);
 }
 if(action==="tickets.public.get"||action==="tickets.public.reply"){
  const id=Number(body.ticket_id),accessToken=String(body.access_token??"").trim();
  if(!Number.isSafeInteger(id)||id<1||!/^[a-f0-9]{64}$/i.test(accessToken))return out({message:"رقم التذكرة أو رمز المتابعة غير صحيح."},400,origin);
  const td=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(accessToken.toLowerCase()));
  const tokenHash=Array.from(new Uint8Array(td),x=>x.toString(16).padStart(2,"0")).join("");
  const {data:ticket,error:ticketError}=await db.from("vortex_support_tickets")
   .select("id,subject,message,category,status,priority,created_at,updated_at")
   .eq("id",id).eq("public_token_hash",tokenHash).maybeSingle();
  if(ticketError)throw ticketError;
  if(!ticket)return out({message:"لم يتم العثور على التذكرة. تأكد من الرقم ورمز المتابعة."},404,origin);
  if(action==="tickets.public.get"){
   const {data:replies,error}=await db.from("vortex_support_replies")
    .select("id,author_type,message,created_at").eq("ticket_id",id).order("created_at",{ascending:true}).limit(200);
   if(error)throw error;
   return out({ticket,replies:replies??[]},200,origin);
  }
  const message=String(body.message??"").trim().slice(0,6000);
  if(message.length<2)return out({message:"اكتب ردًا لا يقل عن حرفين."},400,origin);
  if(ticket.status==="closed")return out({message:"التذكرة مغلقة. افتح تذكرة جديدة لطلب مساعدة إضافية."},409,origin);
  const {data:limited,error:limitError}=await db.rpc("consume_vortex_support_reply_rate",{p_fingerprint:tokenHash});
  if(limitError)throw limitError;
  if(limited!==true)return out({message:"أرسلت ردودًا كثيرة في وقت قصير. حاول بعد قليل."},429,origin);
  const {error:insertError}=await db.from("vortex_support_replies").insert({ticket_id:id,author_type:"customer",message});
  if(insertError)throw insertError;
  const patch:any={updated_at:new Date().toISOString()};
  if(ticket.status==="resolved")patch.status="open";
  const {error:updateError}=await db.from("vortex_support_tickets").update(patch).eq("id",id);
  if(updateError)throw updateError;
  return out({ok:true},201,origin);
 }
 if(!token)return out({message:"يلزم تسجيل الدخول"},401,origin);
 const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authErr}=await auth.auth.getUser(token);
 if(authErr||!user)return out({message:"انتهت جلسة الدخول؛ سجّل مرة أخرى"},401,origin);
 const meta=user.app_metadata??{};
 if(meta.vortex_admin!==true&&meta.vortex_owner!==true&&meta.role!=="admin")return out({message:"الحساب غير مصرح له بدخول الإدارة"},403,origin);
 const perms=Array.isArray(meta.vortex_permissions)?meta.vortex_permissions:[];
 const permissionFor=(a:string):string=>{
  if(["audit.list","security.sessions","sessions.revoke","finance.summary","finance.payments.list","finance.payments.create","admins.list","admins.add","admins.update"].includes(a))return "owner";
  if(a==="stats.get")return "stats";
  if(a==="health.check")return "settings";
  if(a==="bulk.subscriptions")return body.kind==="accounts"?"accounts":"devices";
  if(a.startsWith("accounts."))return "accounts";
  if(a.startsWith("subscribers.")||a.startsWith("installs.")||a.startsWith("bans."))return "devices";
  if(a.startsWith("codes."))return "codes";
  if(a.startsWith("crashes."))return "crashes";
  if(a.startsWith("tickets."))return "settings";
  if(a.startsWith("flags.")||a.startsWith("releases.")||a.startsWith("smartguard."))return "settings";
  return "";
 };
 const needed=permissionFor(action);
 if(needed==="owner"&&user.id!==OWNER_ID)return out({message:"هذا الإجراء متاح لمالك VORTEX فقط"},403,origin);
 if(needed&&needed!=="owner"&&user.id!==OWNER_ID&&!perms.includes(needed))return out({message:"ليس لديك صلاحية تنفيذ هذا الإجراء"},403,origin);
 if(!needed)return out({message:"الإجراء غير معروف"},404,origin);

 const audit=async(act:string,target:string|null=null,details:any={})=>{
  const {error}=await db.from("vortex_admin_audit").insert({actor_id:user.id,actor_email:user.email,action:act,target,details});
  if(error)console.error("vortex-admin audit insert failed",act,error.message);
 };
 try {
 if(action==="security.sessions"){
  const {data,error}=await db.rpc("admin_list_active_auth_sessions");
  if(error)throw error;
  return out(data??[],200,origin);
 }
 if(action==="sessions.revoke"){
  const id=String(body.session_id??"");
  if(!/^[0-9a-f-]{36}$/i.test(id))return out({message:"معرّف الجلسة غير صالح"},400,origin);
  const {data,error}=await db.rpc("admin_revoke_auth_session",{p_session_id:id});
  if(error)throw error;
  await audit("sessions.revoke",id);
  return out({ok:data===true},200,origin);
 }
 if(action==="finance.summary"){
  const {data,error}=await db.rpc("admin_vortex_finance_summary");
  if(error)throw error;
  const row=Array.isArray(data)?data[0]:data;
  return out({payments_30d:Number(row?.payments_30d??0),totals_30d:{EGP:Number(row?.total_egp_30d??0)},active_account_subscriptions:Number(row?.active_account_subscriptions??0),active_device_subscriptions:Number(row?.active_device_subscriptions??0)},200,origin);
 }
 if(action==="finance.payments.list"){
  const {data,error}=await db.from("vortex_manual_payments").select("id,account_code,device_code,customer_email,plan_months,amount_egp,method,reference,note,paid_at,created_at").order("paid_at",{ascending:false}).limit(500);
  if(error)throw error;
  return out((data??[]).map((x:any)=>({...x,amount:x.amount_egp,currency:"EGP"})),200,origin);
 }
 if(action==="finance.payments.create"){
  const accountCode=String(body.account_code??"").trim().toUpperCase()||null;
  const deviceCode=String(body.device_code??"").trim().toUpperCase()||null;
  const months=Number(body.plan_months);
  if((accountCode===null)===(deviceCode===null))return out({message:"أدخل كود حساب واحد أو كود جهاز واحد فقط."},400,origin);
  if(![1,2,3].includes(months))return out({message:"اختار باقة شهر أو شهرين أو 3 شهور."},400,origin);
  const {data,error}=await db.rpc("admin_record_vortex_payment",{
   p_account_code:accountCode,p_device_code:deviceCode,
   p_customer_email:String(body.customer_email??"").trim().toLowerCase().slice(0,180)||null,
   p_name:String(body.name??"").trim().slice(0,160)||null,
   p_plan_months:months,p_method:String(body.method??"other"),
   p_reference:String(body.reference??"").trim().slice(0,120)||null,
   p_note:String(body.note??"").trim().slice(0,500)||null,
   p_paid_at:body.paid_at??new Date().toISOString(),p_actor:user.id
  });
  if(error)throw error;
  const row=Array.isArray(data)?data[0]:data;
  await audit("finance.payments.create",accountCode??deviceCode,{plan_months:months,amount_egp:row?.amount_egp,payment_id:row?.payment_id});
  return out({ok:true,...row},201,origin);
 }
 if(action==="bulk.subscriptions"){
  const kind=String(body.kind??""),ids=Array.isArray(body.ids)?body.ids.slice(0,100):[],active=body.active===true;
  const perms=Array.isArray(meta.vortex_permissions)?meta.vortex_permissions:[];
  if(user.id!==OWNER_ID&&!perms.includes(kind==="accounts"?"accounts":"devices"))return out({message:"لا تملك صلاحية تنفيذ هذا الإجراء الجماعي"},403,origin);
  if(!ids.length)return out({message:"حدد عنصرًا واحدًا على الأقل"},400,origin);
  let query:any;
  if(kind==="accounts"){
   if(ids.some((x:any)=>typeof x!=="string"||(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x)&&!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(x))))return out({message:"قائمة الحسابات غير صالحة"},400,origin);
   const uuidIds=ids.filter((x:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x));
   const codeIds=ids.filter((x:string)=>/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(x));
   let count=0;
   if(uuidIds.length){const {data,error}=await db.from("acct_sub").update({active,updated_at:new Date().toISOString()}).in("user_id",uuidIds).select("user_id");if(error)throw error;count+=(data??[]).length;}
   if(codeIds.length){const {data,error}=await db.from("vortex_account_subscriptions").update({active,updated_at:new Date().toISOString()}).in("account_code",codeIds).select("account_code");if(error)throw error;count+=(data??[]).length;}
   await audit("bulk.subscriptions","accounts",{active,requested:ids.length,updated:count});
   return out({ok:true,updated:count},200,origin);
  }else if(kind==="devices"){
   if(ids.some((x:any)=>typeof x!=="string"||x.length>120))return out({message:"قائمة الأجهزة غير صالحة"},400,origin);
   query=db.from("subscribers").update({active,updated_at:new Date().toISOString()}).in("device_code",ids);
  }else return out({message:"نوع العناصر غير صالح"},400,origin);
  const {data,error}=await query.select(kind==="accounts"?"user_id":"device_code");
  if(error)throw error;const count=data?.length??0;await audit("bulk.subscriptions",kind,{active,requested:ids.length,updated:count});
  return out({ok:true,updated:count},200,origin);
 }

 }catch(e:any){const detail=[e?.message,e?.details,e?.hint,e?.code].filter(Boolean).join(" | ")||String(e??"خطأ غير معروف");console.error("vortex-admin",action,detail);return out({message:"فشل تنفيذ "+action+": "+detail.slice(0,400)},500,origin);}
 try {
 if(action==="stats.get"){
  const now=Date.now(),day=new Date(now-86400000).toISOString(),week=new Date(now-7*86400000).toISOString(),month=new Date(now-30*86400000).toISOString();
  const qs=await Promise.all([
   db.from("installs").select("*",{count:"exact",head:true}),
   db.from("installs").select("*",{count:"exact",head:true}).gte("last_seen",day),
   db.from("installs").select("*",{count:"exact",head:true}).gte("last_seen",week),
   db.from("installs").select("*",{count:"exact",head:true}).gte("last_seen",month),
   db.from("installs").select("*",{count:"exact",head:true}).gte("first_seen",day)
  ]);
  const err=qs.find(x=>x.error);if(err)throw err.error;
  return out({stats:{total:qs[0].count??0,active_today:qs[1].count??0,active_week:qs[2].count??0,active_month:qs[3].count??0,new_today:qs[4].count??0}},200,origin);
 }
 if(action==="subscribers.list"){
  const [{data:subs,error:se},{data:inst,error:ie}]=await Promise.all([db.from("subscribers").select("*").order("created_at",{ascending:false}).limit(2000),db.from("installs").select("device_code,version,country,runs,first_seen,last_seen").limit(5000)]);
  if(se||ie)throw se||ie;const im=new Map((inst??[]).map((x:any)=>[x.device_code,x]));
  return out((subs??[]).map((x:any)=>({...x,...(im.get(x.device_code)??{}),device_code:x.device_code,code:x.device_code,username:x.name??x.device_code,devices:1,max_devices:1})),200,origin);
 }
 if(action==="accounts.list"){
  const users:any[]=[];for(let page=1;page<=50;page++){const {data,error}=await db.auth.admin.listUsers({page,perPage:1000});if(error)throw error;if(data.users.length<1000){users.push(...data.users);break;}users.push(...data.users);}
  const [{data:subs,error:se},{data:devices,error:de},{data:profiles,error:pe},{data:pub,error:pu},{data:external,error:xe},{data:externalDevices,error:xde}]=await Promise.all([
   db.from("acct_sub").select("user_id,name,until,active,max_devices,updated_at"),
   db.from("acct_devices").select("user_id,device_code,device_name,first_seen,last_seen"),
   db.from("profiles").select("id,updated_at"),
   db.from("pubprofile").select("user_id,username,friend_code"),
   db.from("vortex_account_subscriptions").select("account_code,customer_email,name,until,active,max_devices,updated_at,plan_months"),
   db.from("vortex_account_devices").select("account_code,device_code,device_name,first_seen,last_seen")
  ]);
  if(se||de||pe||pu||xe||xde)throw se||de||pe||pu||xe||xde;
  const sm=new Map((subs??[]).map((x:any)=>[x.user_id,x])),pm=new Map((pub??[]).map((x:any)=>[x.user_id,x])),pc=new Map((profiles??[]).map((x:any)=>[x.id,x]));
  const dc=new Map<string,any[]>();for(const d of devices??[]){const a=dc.get(d.user_id)??[];a.push(d);dc.set(d.user_id,a);}
  const rows=users.map((u:any)=>{const s:any=sm.get(u.id),p:any=pm.get(u.id),ds=dc.get(u.id)??[];return {code:u.id,user_id:u.id,username:s?.name??p?.username??u.user_metadata?.username??u.email??"مستخدم",email:u.email??"",phone:u.phone??"",active:s?.active??true,until:s?.until??null,max_devices:s?.max_devices??2,devices:ds.length,device_list:ds,friend_code:p?.friend_code??null,created_at:u.created_at,last_sign_in_at:u.last_sign_in_at,profile_updated_at:(pc.get(u.id) as any)?.updated_at??null,has_subscription:!!s,auth_user:true};});
  const externalMap=new Map<string,any[]>();for(const d of externalDevices??[]){const a=externalMap.get(d.account_code)??[];a.push(d);externalMap.set(d.account_code,a);}
  for(const sub of external??[]){const ds=externalMap.get(sub.account_code)??[];rows.push({code:sub.account_code,account_code:sub.account_code,user_id:null,username:sub.name??sub.customer_email??sub.account_code,email:sub.customer_email??"",phone:"",active:sub.active,until:sub.until,max_devices:sub.max_devices??2,devices:ds.length,device_list:ds,created_at:sub.updated_at,last_sign_in_at:null,friend_code:sub.account_code,has_subscription:true,auth_user:false,plan_months:sub.plan_months});}
  return out(rows,200,origin);
 }
 if(action==="accounts.save"){
  let id=String(body.user_id??body.code??"").trim().toUpperCase();
  if(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(id)){
   const row={account_code:id,customer_email:String(body.email??"").trim().toLowerCase().slice(0,180)||null,name:String(body.name??"").slice(0,160)||null,until:body.until??null,active:body.active!==false,max_devices:Math.max(1,Math.min(20,Number(body.max_devices)||2)),updated_at:new Date().toISOString()};
   const {error}=await db.from("vortex_account_subscriptions").upsert(row,{onConflict:"account_code"});if(error)throw error;
   await audit("accounts.save",id,{active:row.active,until:row.until,max_devices:row.max_devices});
   return out({ok:true,account_code:id},200,origin);
  }
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)){
   const {data:p,error:lookupError}=await db.from("pubprofile").select("user_id").eq("friend_code",id).maybeSingle();
   if(lookupError)throw lookupError;
   if(!p?.user_id)return out({message:"Friend Code أو Account Code غير موجود."},404,origin);
   id=p.user_id;
  }
  const row={user_id:id,name:String(body.name??"").slice(0,160)||null,until:body.until??null,active:body.active!==false,max_devices:Math.max(1,Math.min(20,Number(body.max_devices)||2)),updated_at:new Date().toISOString()};
  const {error}=await db.from("acct_sub").upsert(row,{onConflict:"user_id"});if(error)throw error;await audit("accounts.save",id);return out({ok:true,user_id:id},200,origin);
 }
 if(action==="accounts.delete"){
  const id=String(body.code??"").trim();
  if(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(id)){const {error}=await db.from("vortex_account_subscriptions").delete().eq("account_code",id);if(error)throw error;}
  else {const {error}=await db.from("acct_sub").delete().eq("user_id",id);if(error)throw error;}
  await audit("accounts.delete",id);return out({ok:true},200,origin);
 }
 if(action==="subscribers.save"){const id=String(body.code??body.device_code??"").trim().toUpperCase();if(!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){3}$/.test(id))return out({message:"كود الجهاز غير صالح"},400,origin);const {error}=await db.from("subscribers").upsert({device_code:id,name:String(body.name??"").slice(0,160)||null,until:body.until??null,active:body.active!==false,note:body.note??null},{onConflict:"device_code"});if(error)throw error;await audit("subscribers.save",id);return out({ok:true},200,origin);}
 if(action==="subscribers.delete"){const id=String(body.code??body.device_code??"");const {error}=await db.from("subscribers").delete().eq("device_code",id);if(error)throw error;await audit("subscribers.delete",id);return out({ok:true},200,origin);}
 if(action==="codes.list"){const {data,error}=await db.from("codes").select("*").order("created_at",{ascending:false}).limit(1000);if(error)throw error;return out(data??[],200,origin);}
 if(action==="codes.create"){const days=Math.max(0,Math.min(3650,Number(body.days)||0));const code=crypto.randomUUID().replaceAll("-","").slice(0,16).toUpperCase();const {error}=await db.from("codes").insert({code,name:String(body.name??"").slice(0,160)||null,days,used:false});if(error)throw error;await audit("codes.create",code,{days});return out(code,200,origin);}
 if(action==="crashes.list"){const {data,error}=await db.from("crashlog").select("*").order("created_at",{ascending:false}).limit(Math.min(500,Math.max(1,Number(body.limit)||200)));if(error)throw error;return out(data??[],200,origin);}
 if(action==="crashes.clear"){const {error}=await db.from("crashlog").delete().neq("id",0);if(error)throw error;await audit("crashes.clear");return out({ok:true},200,origin);}
 if(action==="installs.list"){const [{data:inst,error:ie},{data:links,error:le},{data:subs,error:se}]=await Promise.all([db.from("installs").select("device_code,version,country,runs,first_seen,last_seen").order("last_seen",{ascending:false}).limit(2000),db.from("acct_devices").select("device_code,user_id"),db.from("subscribers").select("device_code,name")]);if(ie||le||se)throw ie||le||se;const users:any[]=[];for(let page=1;page<=50;page++){const {data,error}=await db.auth.admin.listUsers({page,perPage:1000});if(error)throw error;users.push(...data.users);if(data.users.length<1000)break;}const emails=new Map(users.map((u:any)=>[u.id,u.email??""]));const names=new Map((subs??[]).map((x:any)=>[x.device_code,x.name]));const byDevice=new Map<string,Set<string>>();for(const link of links??[]){const email=emails.get(link.user_id);if(email){const set=byDevice.get(link.device_code)??new Set<string>();set.add(email);byDevice.set(link.device_code,set);}}return out((inst??[]).map((x:any)=>({...x,account_email:[...(byDevice.get(x.device_code)??[])].join("، ")||names.get(x.device_code)||"غير مرتبط بحساب معروف"})),200,origin);}
 if(action==="bans.list"){const {data,error}=await db.from("vortex_device_bans").select("*").order("created_at",{ascending:false}).limit(1000);if(error)throw error;return out((data??[]).map((x:any)=>({...x,active:!!x.active&&(!x.expires_at||Date.parse(x.expires_at)>Date.now())})),200,origin);}
 if(action==="bans.save"){const code=String(body.device_code??"").trim().toUpperCase();const reason=String(body.reason??"").trim();if(!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){3}$/.test(code)||!reason)return out({message:"أدخل كود جهاز صحيحًا وسبب الحظر."},400,origin);const {error}=await db.from("vortex_device_bans").upsert({device_code:code,reason,expires_at:body.expires_at??null,active:true,created_by:user.id},{onConflict:"device_code"});if(error)throw error;await audit("bans.save",code);return out({ok:true},200,origin);}
 if(action==="bans.delete"||action==="bans.unban"){const {error}=await db.from("vortex_device_bans").update({active:false}).eq("id",Number(body.id));if(error)throw error;await audit("bans.unban",String(body.id));return out({ok:true},200,origin);}
 if(action==="flags.list"){const {data,error}=await db.from("vortex_feature_flags").select("*").order("key");if(error)throw error;return out(data??[],200,origin);}
 if(action==="flags.save"){const key=String(body.key??"").trim();if(!/^[a-z0-9_]{2,64}$/i.test(key))return out({message:"مفتاح الميزة غير صالح"},400,origin);const {error}=await db.from("vortex_feature_flags").upsert({key,label:String(body.label??key).slice(0,100),description:String(body.description??"").slice(0,500),enabled:body.enabled===true,updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"key"});if(error)throw error;await audit("flags.save",key);return out({ok:true},200,origin);}
 if(action==="tickets.thread"){
  const id=Number(body.id);
  if(!Number.isSafeInteger(id)||id<1)return out({message:"رقم التذكرة غير صالح"},400,origin);
  const {data,error}=await db.from("vortex_support_replies").select("id,author_type,message,created_at,actor_id").eq("ticket_id",id).order("created_at",{ascending:true}).limit(200);
  if(error)throw error;
  return out(data??[],200,origin);
 }
 if(action==="tickets.reply"){
  const id=Number(body.id),message=String(body.message??"").trim().slice(0,6000);
  if(!Number.isSafeInteger(id)||id<1||message.length<2)return out({message:"رقم التذكرة أو الرد غير صالح"},400,origin);
  const {data:ticket,error:ticketError}=await db.from("vortex_support_tickets").select("id,status").eq("id",id).maybeSingle();
  if(ticketError)throw ticketError;
  if(!ticket)return out({message:"التذكرة غير موجودة"},404,origin);
  const {error:insertError}=await db.from("vortex_support_replies").insert({ticket_id:id,author_type:"admin",message,actor_id:user.id});
  if(insertError)throw insertError;
  const patch:any={updated_at:new Date().toISOString()};
  if(ticket.status==="open")patch.status="in_progress";
  const {error:updateError}=await db.from("vortex_support_tickets").update(patch).eq("id",id);
  if(updateError)throw updateError;
  await audit("tickets.reply",String(id),{message_length:message.length});
  return out({ok:true},201,origin);
 }
 if(action==="tickets.list"){const {data,error}=await db.from("vortex_support_tickets").select("id,subject,message,requester,whatsapp,category,priority,status,assigned_to,created_at,updated_at").order("created_at",{ascending:false}).limit(500);if(error)throw error;return out((data??[]).map((x:any)=>({...x,body:x.message,category:x.category??"support"})),200,origin);}
 if(action==="tickets.save"||action==="tickets.update"){const id=Number(body.id);const patch:any={updated_at:new Date().toISOString()};if(["open","in_progress","resolved","closed"].includes(body.status))patch.status=body.status;if(["low","normal","high","urgent"].includes(body.priority))patch.priority=body.priority;if(body.assigned_to!==undefined)patch.assigned_to=String(body.assigned_to).slice(0,180)||null;const {error}=await db.from("vortex_support_tickets").update(patch).eq("id",id);if(error)throw error;await audit("tickets.update",String(id),patch);return out({ok:true},200,origin);}
 if(action==="tickets.delete"){const id=Number(body.id);if(!Number.isSafeInteger(id)||id<=0)return out({message:"رقم التذكرة غير صالح"},400,origin);const {data:ticket,error:readError}=await db.from("vortex_support_tickets").select("id,status,subject").eq("id",id).maybeSingle();if(readError)throw readError;if(!ticket)return out({message:"التذكرة غير موجودة"},404,origin);if(ticket.status!=="resolved")return out({message:"يمكن حذف التذاكر التي تم حلها فقط"},409,origin);const {error}=await db.from("vortex_support_tickets").delete().eq("id",id);if(error)throw error;await audit("tickets.delete",String(id),{subject:ticket.subject});return out({ok:true},200,origin);}
 if(action==="audit.list"){if(user.id!==OWNER_ID)return out({message:"سجل العمليات متاح لمالك VORTEX فقط"},403,origin);const {data,error}=await db.from("vortex_admin_audit").select("id,actor_id,actor_email,action,target,details,created_at").order("created_at",{ascending:false}).limit(300);if(error)throw error;return out(data??[],200,origin);}
 // security.sessions is implemented above via the restricted SQL RPC.

 if(action==="admins.list"){
  if(user.id!==OWNER_ID)return out({message:"إدارة المديرين متاحة لمالك VORTEX فقط"},403,origin);
  const users:any[]=[];
  for(let page=1;page<=50;page++){const {data,error}=await db.auth.admin.listUsers({page,perPage:1000});if(error)throw error;users.push(...data.users);if(data.users.length<1000)break;}
  return out(users.filter((u:any)=>u.app_metadata?.vortex_admin===true||u.app_metadata?.vortex_owner===true).map((u:any)=>({id:u.id,email:u.email??"",name:u.user_metadata?.name??u.email,permissions:Array.isArray(u.app_metadata?.vortex_permissions)?u.app_metadata.vortex_permissions:[],is_owner:u.id===OWNER_ID,created_at:u.created_at,last_sign_in_at:u.last_sign_in_at})),200,origin);
 }
 if(action==="admins.update"){
  if(user.id!==OWNER_ID)return out({message:"إدارة المديرين متاحة لمالك VORTEX فقط"},403,origin);
  const id=String(body.user_id??body.id??"");
  const allowed=["stats","devices","accounts","codes","crashes","settings"];
  const permissions=Array.isArray(body.permissions)?[...new Set(body.permissions.filter((x:string)=>allowed.includes(x)))]:[];
  if(!id||id===OWNER_ID)return out({message:"معرّف المدير غير صالح"},400,origin);
  const {data:target,error:readError}=await db.auth.admin.getUserById(id);if(readError)throw readError;
  if(!target.user||target.user.app_metadata?.vortex_owner===true)return out({message:"لا يمكن تعديل المالك الرئيسي"},400,origin);
  const next={...(target.user.app_metadata??{}),vortex_admin:true,vortex_permissions:permissions};
  const {error}=await db.auth.admin.updateUserById(id,{app_metadata:next});if(error)throw error;
  await audit("admins.update",id,{permissions});return out({ok:true,permissions},200,origin);
 }
 if(action==="admins.add"){
  if(user.id!==OWNER_ID)return out({message:"إضافة مدير متاحة لمالك VORTEX فقط"},403,origin);
  const email=String(body.email??"").trim().toLowerCase(),name=String(body.name??"").trim().slice(0,120);
  const allowed=["stats","devices","accounts","codes","crashes","settings"];
  const permissions=Array.isArray(body.permissions)?[...new Set(body.permissions.filter((x:string)=>allowed.includes(x)))]:[];
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!permissions.length)return out({message:"أدخل بريدًا صحيحًا وصلاحية واحدة على الأقل"},400,origin);
  // Search existing Auth users first: inviteUserByEmail rejects an already-registered email.
  // Never downgrade or overwrite the primary owner.
  let existing:any=null, searchedAll=false;
  for(let page=1;page<=50;page++){
   const {data:usersPage,error:listError}=await db.auth.admin.listUsers({page,perPage:1000});
   if(listError)throw listError;
   const pageUsers=usersPage?.users??[];
   existing=pageUsers.find((x:any)=>String(x.email??"").toLowerCase()===email)??null;
   if(existing){searchedAll=true;break;}
   if(pageUsers.length<1000){searchedAll=true;break;}
  }
  if(!searchedAll)return out({message:"تعذر التأكد من وجود الحساب ضمن حد البحث الآمن؛ لم يتم إرسال دعوة."},503,origin);
  if(existing){
   if(existing.id===OWNER_ID||existing.app_metadata?.vortex_owner===true)
    return out({message:"لا يمكن استبدال صلاحيات المالك الرئيسي."},400,origin);
   const next={...(existing.app_metadata??{}),vortex_admin:true,vortex_permissions:permissions};
   const {error:updateExistingError}=await db.auth.admin.updateUserById(existing.id,{app_metadata:next});
   if(updateExistingError)throw updateExistingError;
   await audit("admins.add",existing.id,{email,permissions,existing:true});
   return out({ok:true,invited:false,email},200,origin);
  }
  const {data:invited,error}=await db.auth.admin.inviteUserByEmail(email,{data:{name}});
  if(error)throw error;
  if(!invited.user)return out({message:"لم يتم إنشاء دعوة المدير"},500,origin);
  const {error:updateError}=await db.auth.admin.updateUserById(invited.user.id,{app_metadata:{...(invited.user.app_metadata??{}),vortex_admin:true,vortex_permissions:permissions}});
  if(updateError)throw updateError;
  await audit("admins.add",invited.user.id,{email,permissions,existing:false});
  return out({ok:true,invited:true,email},200,origin);
 }
 if(action==="health.check"){const [{count:installs,error:e1},{count:crashes,error:e2},{count:auditCount,error:e3}]=await Promise.all([db.from("installs").select("*",{count:"exact",head:true}),db.from("crashlog").select("*",{count:"exact",head:true}),db.from("vortex_admin_audit").select("*",{count:"exact",head:true})]);if(e1||e2||e3)throw e1||e2||e3;return out({database:true,installs:installs??0,crashes:crashes??0,audit_events:auditCount??0,checked_at:new Date().toISOString()},200,origin);}
 if(action==="smartguard.list"||action==="smartguard.get"){
  const {data,error}=await db.from("vortex_update_events").select("release_id,device_hash,event_type,from_version,to_version,error_code,created_at").gte("created_at",new Date(Date.now()-86400000).toISOString()).order("created_at",{ascending:false}).limit(2000);
  if(error)throw error;
  const rows=data??[],count=(k:string)=>rows.filter((x:any)=>String(x.event_type).toLowerCase().includes(k)).length;
  const items=rows.map((x:any)=>({release_id:x.release_id,event_type:x.event_type,from_version:x.from_version,to_version:x.to_version,error_code:x.error_code,created_at:x.created_at}));
  return out({devices:new Set(rows.map((x:any)=>x.device_hash).filter(Boolean)).size,events:rows.length,downloads:count("download_succeeded"),installs:count("install_succeeded"),failures:count("failed"),rollbacks:count("rollback"),items},200,origin);
 }
 if(action==="releases.list"){
  const [{data:rows,error:re},{count:installs,error:ie},{data:crashes,error:ce}]=await Promise.all([
   db.from("vortex_releases").select("*").order("published_at",{ascending:false}).limit(200),
   db.from("installs").select("device_code",{count:"exact",head:true}),
   db.from("crashlog").select("version").gte("created_at",new Date(Date.now()-86400000).toISOString()).limit(5000)
  ]);
  if(re||ie||ce)throw re||ie||ce;
  const items=rows??[],counts=new Map<string,number>();
  for(const c of crashes??[])counts.set(c.version??"غير معروف",(counts.get(c.version??"غير معروف")??0)+1);
  const alerts=[...counts.entries()].filter(([,n])=>n>=3).map(([version,count])=>({version,count}));
  return out({releases:items.map((x:any)=>({...x,crashes_24h:counts.get(x.version)??0})),summary:{
   total_installs:installs??0,active_releases:items.filter((x:any)=>x.is_active).length,
   total_downloads:items.reduce((n:number,x:any)=>n+Number(x.download_count??0),0),crashes_24h:(crashes??[]).length
  },alerts},200,origin);
 }

 if(action==="releases.save"){
  const version=String(body.version??"").trim(),channel=String(body.channel??"").trim(),storagePath=String(body.storage_path??"").trim(),fileName=String(body.file_name??"").trim(),fileSize=Number(body.file_size);
  const notes=String(body.notes??"").trim().slice(0,4000),minimumVersion=String(body.minimum_version??"").trim();
  const versionRe=/^\d{1,6}(?:\.\d{1,6}){0,3}$/;
  if(!versionRe.test(version))return out({message:"صيغة رقم الإصدار غير صحيحة"},400,origin);
  if(!["stable","beta"].includes(channel))return out({message:"قناة الإصدار يجب أن تكون stable أو beta"},400,origin);
  if(!storagePath.startsWith(version+"/")||!/^[a-zA-Z0-9._/-]{1,300}$/.test(storagePath)||storagePath.includes(".."))return out({message:"مسار ملف الإصدار غير صالح"},400,origin);
  if(!/^[a-zA-Z0-9._ -]{1,120}\.exe$/i.test(fileName))return out({message:"اسم ملف EXE غير صالح"},400,origin);
  if(!Number.isSafeInteger(fileSize)||fileSize<1||fileSize>314572800)return out({message:"حجم ملف الإصدار غير مسموح"},400,origin);
  if(minimumVersion)return out({message:"حقل الحد الأدنى لإصدار العميل غير مفعل حاليًا."},400,origin);
  const folder=storagePath.slice(0,storagePath.lastIndexOf("/")),objectName=storagePath.slice(storagePath.lastIndexOf("/")+1);
  const {data:objects,error:storageError}=await db.storage.from("vortex-releases").list(folder,{search:objectName,limit:100});
  if(storageError)throw storageError;
  const storedObject=(objects??[]).find((x:any)=>x.name===objectName);
  if(!storedObject)return out({message:"ملف الإصدار غير موجود في مخزن التحديثات"},400,origin);
  const storedSize=Number(storedObject.metadata?.size??storedObject.metadata?.contentLength??0);
  if(!Number.isSafeInteger(storedSize)||storedSize!==fileSize)return out({message:"حجم الملف في المخزن لا يطابق الحجم المعلن"},400,origin);
  let initialRollout=100;
  if(channel==="stable"){
   const {data:previous,error:previousError}=await db.from("vortex_releases").select("id").eq("channel","stable").eq("is_active",true).order("published_at",{ascending:false}).limit(100);
   if(previousError)throw previousError;
   if((previous??[]).length){initialRollout=10;const {error}=await db.from("vortex_releases").update({rollout_percentage:100,force_rollback:false,updated_at:new Date().toISOString()}).in("id",previous.map((x:any)=>x.id));if(error)throw error;}
  }
  const {data:saved,error}=await db.from("vortex_releases").insert({
   version,channel,notes:notes||null,minimum_version:minimumVersion||null,storage_path:storagePath,file_name:fileName,file_size:fileSize,
   is_active:true,rollout_percentage:initialRollout,download_count:0,force_rollback:false,published_at:new Date().toISOString(),updated_at:new Date().toISOString()
  }).select("id,version,channel,rollout_percentage").single();
  if(error)throw error;
  await audit("releases.save",String(saved.id),{version,channel,initial_rollout:initialRollout,file_size:fileSize});
  return out({ok:true,id:saved.id,version:saved.version,initial_rollout:saved.rollout_percentage},201,origin);
 }
 if(action==="releases.control"){
  const id=Number(body.id);if(!Number.isSafeInteger(id)||id<1)return out({message:"رقم الإصدار غير صالح"},400,origin);
  const patch:any={updated_at:new Date().toISOString(),force_rollback:false};
  if(body.is_active!==undefined){if(typeof body.is_active!=="boolean")return out({message:"حالة الإصدار غير صالحة"},400,origin);patch.is_active=body.is_active;}
  if(body.rollout_percentage!==undefined){const p=Number(body.rollout_percentage);if(!Number.isInteger(p)||p<0||p>100)return out({message:"نسبة الطرح يجب أن تكون من 0 إلى 100"},400,origin);patch.rollout_percentage=p;}
  if(Object.keys(patch).length<=2)return out({message:"لا توجد تغييرات صالحة"},400,origin);
  const {data,error}=await db.from("vortex_releases").update(patch).eq("id",id).select("id,version").maybeSingle();
  if(error)throw error;if(!data)return out({message:"الإصدار غير موجود"},404,origin);
  await audit("releases.control",String(id),patch);return out({ok:true,version:data.version},200,origin);
 }
 if(action==="releases.cleanup"){
  const storagePath=String(body.storage_path??"").trim();
  if(!/^\d{1,6}(?:\.\d{1,6}){0,3}\/[a-zA-Z0-9._/-]{1,250}$/.test(storagePath)||storagePath.includes(".."))
    return out({message:"مسار الملف غير صالح"},400,origin);
  const {data:references,error:referenceError}=await db.from("vortex_releases").select("id").eq("storage_path",storagePath).limit(1);
  if(referenceError)throw referenceError;
  if((references??[]).length)return out({message:"لا يمكن حذف ملف مرتبط بإصدار مسجل"},409,origin);
  const {data:removed,error:removeError}=await db.storage.from("vortex-releases").remove([storagePath]);
  if(removeError)throw removeError;
  await audit("releases.cleanup",storagePath);
  return out({ok:true,removed:(removed??[]).length},200,origin);
 }
 if(action==="releases.rollback"){
  const id=Number(body.id);if(!Number.isSafeInteger(id)||id<1)return out({message:"رقم الإصدار غير صالح"},400,origin);
  const {data,error}=await db.rpc("admin_rollback_vortex_release",{p_release_id:id});
  if(error)throw error;
  const row=Array.isArray(data)?data[0]:data;
  const version=String(row?.release_version??"");
  await audit("releases.rollback",String(id),{version});
  return out({ok:true,id,version},200,origin);
 }
 if(action==="releases.download"){
  const id=Number(body.id);if(!Number.isSafeInteger(id)||id<1)return out({message:"رقم الإصدار غير صالح"},400,origin);
  const {error}=await db.rpc("increment_vortex_release_download",{p_release_id:id});
  if(error)throw error;return out({ok:true},200,origin);
 }

 return out({message:"الإجراء غير مدعوم في خدمة الإدارة الحالية",action},400,origin);
 } catch(e:any){const detail=[e?.message,e?.details,e?.hint,e?.code].filter(Boolean).join(" | ")||String(e??"خطأ غير معروف");console.error("vortex-admin",action,detail);return out({message:"فشل تنفيذ "+action+": "+detail.slice(0,400)},500,origin);}
});
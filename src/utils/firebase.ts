import { initializeApp, getApps } from 'firebase/app';
import {
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateEmail,
  updatePassword,
  type User,
  type Unsubscribe,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  Category, CouponDefinition, CustomerUser, HeroSlide, LandingPageConfig,
  Order, OrderStatus, PaymentMessage, PaymentMessageStatus, Product, SiteSettings,
  SpecialOfferSettings,
} from '../types';

// Firebase Authentication is retained only for existing Google sign-in continuity.
// All store, catalog, customer-profile, order and payment data is stored in Cloudflare D1/R2.
export const ADMIN_FIREBASE_EMAIL = 'shamimrez22@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = 'cloudflare-d1';
export const ADMIN_USERNAME_ALIAS = 'shamimrez22';
const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export enum OperationType { CREATE='create', UPDATE='update', DELETE='delete', LIST='list', GET='get', WRITE='write' }
export interface FirestoreErrorInfo {
  error: string; operationType: OperationType; path: string | null;
  authInfo: { userId?: string | null; email?: string | null; emailVerified?: boolean | null; };
}
export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  throw new Error(JSON.stringify({error:error instanceof Error?error.message:String(error),operationType,path,authInfo:{userId:auth.currentUser?.uid,email:auth.currentUser?.email,emailVerified:auth.currentUser?.emailVerified}}));
}
export function formatFirestoreErrorForToast(raw?: string): string {
  if(!raw) return 'Cloud database request failed.';
  try { const value=JSON.parse(raw) as Partial<FirestoreErrorInfo>; return value.error || raw.slice(0,140); } catch { return raw.slice(0,140); }
}
export async function testFirestoreConnection(): Promise<void> {
  try { const res=await fetch('/api/health',{cache:'no-store'}); if(!res.ok) console.warn('Cloudflare D1 API is not ready.'); } catch { /* offline */ }
}
export function sanitizeFirestoreId(raw: string): string {
  return String(raw||'').trim().replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,128) || 'record';
}
export function isVerifiedFirebaseAdmin(user: User | null): boolean {
  return Boolean(user?.emailVerified && user.email?.toLowerCase()===ADMIN_FIREBASE_EMAIL.toLowerCase());
}
export function hasFirebasePasswordProvider(user: User | null): boolean {
  return Boolean(user?.providerData.some(p=>p.providerId==='password'));
}
async function getBearerToken(): Promise<string | null> {
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}
async function api<T=any>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const bearer = token === undefined ? await getBearerToken() : token;
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) headers.set('content-type','application/json');
  if (bearer) headers.set('authorization','Bearer '+bearer);
  const response = await fetch(path,{...init,headers,cache:init.cache || 'no-store'});
  const payload = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(String(payload?.error || payload?.message || 'Cloudflare API request failed ('+response.status+').'));
  return payload as T;
}
const post = <T=any>(path:string,body:unknown,token?:string|null)=>api<T>(path,{method:'POST',body:JSON.stringify(body)},token);
function poll<T>(load:()=>Promise<T>, callback:(value:T)=>void, interval=20000):Unsubscribe {
  let active=true; let timer=0;
  const run=async()=>{try{const value=await load();if(active)callback(value);}catch{/* keep previous UI state */}};
  void run(); timer=window.setInterval(()=>void run(),interval);
  return ()=>{active=false;window.clearInterval(timer);};
}

export async function signInAdminWithEmailPassword(usernameOrEmail:string,password:string):Promise<User>{
  const email=usernameOrEmail.trim().toLowerCase()==='shamim'?ADMIN_FIREBASE_EMAIL:usernameOrEmail.trim();
  const credential=await signInWithEmailAndPassword(auth,email,password);
  if(!isVerifiedFirebaseAdmin(credential.user)){await signOut(auth);throw new Error('শুধুমাত্র অনুমোদিত অ্যাডমিন Gmail দিয়ে প্রবেশ করা যাবে।');}
  return credential.user;
}
export async function sendAdminPasswordReset(usernameOrEmail:string):Promise<void>{
  const email=usernameOrEmail.trim().toLowerCase()==='shamim'?ADMIN_FIREBASE_EMAIL:usernameOrEmail.trim();
  if(email.toLowerCase()!==ADMIN_FIREBASE_EMAIL.toLowerCase()) throw new Error('অনুমোদিত অ্যাডমিন Gmail দিন।');
  await sendPasswordResetEmail(auth,email);
}
export async function updateAdminFirebaseCredentials(input:{currentPassword:string;newEmail?:string;newPassword?:string}):Promise<{message:string;emailVerificationSent?:boolean}>{
  if(!isVerifiedFirebaseAdmin(auth.currentUser))throw new Error('অনুমোদিত অ্যাডমিন Gmail দিয়ে সাইন ইন করুন।');
  const username=(input.newEmail||'').trim() || 'SHAMIM';
  const password=(input.newPassword||'').trim();
  if(username.length<3||username.length>48)throw new Error('USERNAME MUST BE 3 TO 48 CHARACTERS');
  if(password && password.length<8)throw new Error('PASSWORD MUST BE AT LEAST 8 CHARACTERS');
  if(!password && !username)throw new Error('নতুন Username অথবা Password লিখুন।');
  const token=await getBearerToken();
  await post('/api/admin/bootstrap-credentials',{newUsername:username,newPassword:password},token);
  return {message:'Cloudflare D1 Admin Username/Password সফলভাবে আপডেট হয়েছে। এখন থেকে Username ও Password দিয়ে লগইন করতে পারবেন।'};
}

export async function signInAdminWithGoogle():Promise<User>{
  const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
  const user=(await signInWithPopup(auth,provider)).user;
  if(!isVerifiedFirebaseAdmin(user)){await signOut(auth);throw new Error('শুধুমাত্র অনুমোদিত অ্যাডমিন Gmail দিয়ে প্রবেশ করা যাবে।');}
  return user;
}
export async function signOutAdminFromFirebase():Promise<void>{await signOut(auth);}
export function subscribeFirebaseAuth(callback:(user:User|null)=>void):Unsubscribe{return onAuthStateChanged(auth,callback);}
export function getCurrentFirebaseUser():User|null{return auth.currentUser;}

export async function saveProductToFirestore(product:Product):Promise<boolean>{
  try{await post('/api/admin/products/upsert',{product});return true;}catch{return false;}
}
export async function deleteProductFromFirestore(productId:string):Promise<boolean>{
  try{await api('/api/admin/products/'+encodeURIComponent(productId),{method:'DELETE'});return true;}catch{return false;}
}
export async function saveLandingPageToFirestore(page:LandingPageConfig):Promise<boolean>{
  try{await post('/api/admin/landing-pages/upsert',{landingPage:page});return true;}catch{return false;}
}
export async function deleteLandingPageFromFirestore(id:string):Promise<boolean>{
  try{await api('/api/admin/landing-pages/'+encodeURIComponent(id),{method:'DELETE'});return true;}catch{return false;}
}
export async function saveSiteSettingsToFirestore(settings:SiteSettings,_skipAdminCheck=false):Promise<boolean>{
  try{await post('/api/admin/settings',{settings});return true;}catch{return false;}
}
export async function checkSiteSettingsDocExists():Promise<boolean>{
  try{const result=await api<{settings?:SiteSettings|null}>('/api/store/settings',{},null);return Boolean(result.settings);}catch{return false;}
}
export type StoreMetaData = Record<string,unknown>;
export async function saveStoreMetaToFirestore(_patch:StoreMetaData):Promise<boolean>{return true;}
export function subscribeLiveStoreMetaFromFirestore(callback:(meta:Record<string,unknown>)=>void):Unsubscribe{
  return poll(async()=>({}),callback,60000);
}
export async function saveCategoryToFirestore(category:Category,sortOrder=0):Promise<boolean>{
  try{await post('/api/admin/categories/upsert',{category,sortOrder});return true;}catch{return false;}
}
export async function deleteCategoryFromFirestore(id:string):Promise<boolean>{
  try{await api('/api/admin/categories/'+encodeURIComponent(id),{method:'DELETE'});return true;}catch{return false;}
}
export function subscribeLiveCategoriesFromFirestore(callback:(items:Category[],serverConfirmed?:boolean)=>void):Unsubscribe{
  return poll(async()=>{const r=await api<{categories:Category[]}>('/api/store/categories',{},null);return r.categories||[];},items=>callback(items,true));
}
export async function saveCouponToFirestore(coupon:CouponDefinition):Promise<boolean>{
  try{await post('/api/admin/coupons/upsert',{coupon});return true;}catch{return false;}
}
export async function deleteCouponFromFirestore(code:string):Promise<boolean>{
  try{await api('/api/admin/coupons/'+encodeURIComponent(code),{method:'DELETE'});return true;}catch{return false;}
}
export function subscribeLiveCouponsFromFirestore(callback:(items:CouponDefinition[],serverConfirmed?:boolean)=>void):Unsubscribe{
  return poll(async()=>{const r=await api<{coupons:CouponDefinition[]}>('/api/store/coupons',{},null);return r.coupons||[];},items=>callback(items,true));
}
export async function saveHeroSlideToFirestore(slide:HeroSlide,sortOrder=0):Promise<boolean>{
  try{await post('/api/admin/hero-slides/upsert',{slide,sortOrder});return true;}catch{return false;}
}
export async function deleteHeroSlideFromFirestore(id:string):Promise<boolean>{
  try{await api('/api/admin/hero-slides/'+encodeURIComponent(id),{method:'DELETE'});return true;}catch{return false;}
}
export function subscribeLiveHeroSlidesFromFirestore(callback:(items:HeroSlide[],serverConfirmed?:boolean)=>void):Unsubscribe{
  return poll(async()=>{const r=await api<{offers:SpecialOfferSettings|null}>('/api/store/offers',{},null);return r.offers?.heroSlides||[];},items=>callback(items,true));
}
export async function syncAllStoreDataToFirestore(input:{
  products:Product[];landingPages:LandingPageConfig[];settings:SiteSettings;categories:Category[];
  coupons:CouponDefinition[];offers:SpecialOfferSettings;
}):Promise<{products:number;landingPages:number;categories:number;coupons:number;slides:number}>{
  let productCount=0;
  for(let i=0;i<input.products.length;i+=10){
    const batch=input.products.slice(i,i+10);
    const result=await post<{count?:number}>('/api/admin/products',{products:batch});
    productCount+=result.count??batch.length;
  }
  await post('/api/admin/landing-pages',{landingPages:input.landingPages});
  await post('/api/admin/categories',{categories:input.categories});
  await post('/api/admin/coupons',{coupons:input.coupons});
  await post('/api/admin/settings',{settings:input.settings});
  await post('/api/admin/offers',{offers:input.offers});
  return {products:productCount,landingPages:input.landingPages.length,categories:input.categories.length,coupons:input.coupons.length,slides:input.offers.heroSlides.length};
}
export async function loadProductsFromFirestore():Promise<Product[]>{
  const r=await api<{products:Product[]}>('/api/store/products?limit=100',{},null);return r.products||[];
}
export async function fetchAdminProductsFromFirestore(input:{page:number;limit:number;query?:string},token?:string):Promise<{products:Product[];total:number}>{
  const params=new URLSearchParams({page:String(input.page),limit:String(input.limit)});
  if(input.query?.trim())params.set('q',input.query.trim());
  const r=await api<{products:Product[];total:number}>('/api/admin/products?'+params.toString(),{},token);
  return {products:Array.isArray(r.products)?r.products:[],total:Number(r.total)||0};
}

export function subscribeLiveProductsFromFirestore(callback:(items:Product[],hasDocs?:boolean,serverConfirmed?:boolean)=>void):Unsubscribe{
  return poll(async()=>{const r=await api<{products:Product[]}>('/api/store/products?limit=100',{},null);return r.products||[];},items=>callback(items,items.length>0,true),60000);
}
export function subscribeLiveLandingPagesFromFirestore(callback:(items:LandingPageConfig[],hasDocs?:boolean,serverConfirmed?:boolean)=>void):Unsubscribe{
  return poll(async()=>{const r=await api<{landingPages:LandingPageConfig[]}>('/api/store/landing-pages',{},null);return r.landingPages||[];},items=>callback(items,items.length>0,true));
}
export function subscribeLiveSiteSettingsFromFirestore(callback:(settings:SiteSettings)=>void):Unsubscribe{
  return poll(async()=>{const r=await api<{settings:SiteSettings}>('/api/store/settings',{},null);return r.settings;},settings=>{if(settings)callback(settings);});
}
export async function signInCustomerWithGoogle():Promise<{user:User;profile:CustomerUser}>{
  const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
  const user=(await signInWithPopup(auth,provider)).user;
  const profile=await loadOrCreateCustomerProfile(user);return {user,profile};
}
export async function loadOrCreateCustomerProfile(user:User):Promise<CustomerUser>{
  const token=await user.getIdToken();
  return api<CustomerUser>('/api/auth/google-profile',{method:'POST',body:JSON.stringify({name:user.displayName||user.email?.split('@')[0]||'Customer',email:user.email||'',phone:user.phoneNumber||''})},token)
    .then(r=>(r as any).user||r);
}
export async function saveCustomerProfileToFirestore(profile:CustomerUser):Promise<CustomerUser>{
  const token=await getBearerToken();if(!token)throw new Error('অনুগ্রহ করে আবার সাইন ইন করুন।');
  const result=await api<{user:CustomerUser}>('/api/auth/profile',{method:'PUT',body:JSON.stringify(profile)},token);return result.user;
}
export async function createOrderInFirestore(order:Order):Promise<boolean>{
  try{const token=await getBearerToken();await post('/api/orders',order,token);return true;}catch{return false;}
}
export async function loadMyOrdersFromFirestore():Promise<Order[]>{
  const token=await getBearerToken();if(!token)return [];
  const r=await api<{orders:Order[]}>('/api/auth/my-orders',{},token);return r.orders||[];
}
export async function fetchAdminOrdersFromFirestore():Promise<Order[]>{
  const r=await api<{orders:Order[]}>('/api/admin/orders');return r.orders||[];
}
export function subscribeAdminOrdersFromFirestore(callback:(orders:Order[],serverConfirmed?:boolean)=>void,onError?:(error:Error)=>void):Unsubscribe{
  let active=true;let previous='';
  const timer=window.setInterval(async()=>{if(!active)return;try{const r=await api<{orders:Order[]}>('/api/admin/orders');const rows=r.orders||[];const signature=JSON.stringify(rows);if(signature!==previous){previous=signature;callback(rows,true);}}catch(e){onError?.(e instanceof Error?e:new Error(String(e)));}},15000);
  void fetchAdminOrdersFromFirestore().then(rows=>{if(active){previous=JSON.stringify(rows);callback(rows,true);}}).catch(e=>onError?.(e instanceof Error?e:new Error(String(e))));
  return ()=>{active=false;window.clearInterval(timer);};
}
export async function updateOrderInFirestore(order:Order):Promise<boolean>{
  try{await api('/api/admin/orders/'+encodeURIComponent(order.id),{method:'PUT',body:JSON.stringify(order)});return true;}catch{return false;}
}
export async function deleteOrderFromFirestore(id:string):Promise<boolean>{
  try{await api('/api/admin/orders/'+encodeURIComponent(id),{method:'DELETE'});return true;}catch{return false;}
}
export async function savePaymentMessageToFirestore(message:PaymentMessage):Promise<boolean>{
  try{await api('/api/payment-messages',{method:'POST',body:JSON.stringify({message})},null);return true;}catch{return false;}
}
export async function fetchPaymentMessagesFromFirestore(token?:string):Promise<PaymentMessage[]>{
  const r=await api<{messages:PaymentMessage[]}>('/api/admin/payment-messages',{},token);return r.messages||[];
}
export function subscribePaymentMessagesFromFirestore(callback:(messages:PaymentMessage[])=>void,onError?:(error:Error)=>void,token?:string):Unsubscribe{
  let active=true;const timer=window.setInterval(async()=>{if(!active)return;try{callback(await fetchPaymentMessagesFromFirestore(token));}catch(e){onError?.(e instanceof Error?e:new Error(String(e)));}},20000);
  void fetchPaymentMessagesFromFirestore(token).then(v=>{if(active)callback(v);}).catch(e=>onError?.(e instanceof Error?e:new Error(String(e))));
  return ()=>{active=false;window.clearInterval(timer);};
}
export async function updatePaymentMessageStatusInFirestore(id:string,status:PaymentMessageStatus,token?:string|null):Promise<boolean>{
  try{await api('/api/admin/payment-messages/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({status})},token);return true;}catch{return false;}
}
export async function deletePaymentMessageFromFirestore(id:string,token?:string|null):Promise<boolean>{
  try{await api('/api/admin/payment-messages/'+encodeURIComponent(id),{method:'DELETE'},token);return true;}catch{return false;}
}

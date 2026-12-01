const encoder=new TextEncoder();
export const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export function b64(value){const a=new Uint8Array(value);let text='';for(let i=0;i<a.length;i+=32768)text+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(text)}
export const hex=value=>Array.from(new Uint8Array(value),v=>v.toString(16).padStart(2,'0')).join('');
export const sha=async value=>crypto.subtle.digest('SHA-256',typeof value==='string'?encoder.encode(value):value);
function base32(bytes){let text='',bits=0,value=0;for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){text+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(value>>>(bits-5))&31];bits-=5}}if(bits)text+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(value<<(5-bits))&31];return text}
export function normalizeCode(value){const code=String(value).trim().toUpperCase().replace(/^JRVS[-\s]+/,'').replace(/[-\s]/g,'');if(!/^[A-Z2-7]{26}$/.test(code))throw Error('Use the complete connection code shown in MainFrame.');return code}
export async function identityCode(publicKey,signingKey){const a=un64(publicKey),b=un64(signingKey),all=new Uint8Array(a.length+b.length);all.set(a);all.set(b,a.length);return base32(new Uint8Array(await sha(all))).slice(0,26)}
export async function newPhone(){const keys=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);const raw=await crypto.subtle.exportKey('raw',keys.publicKey);return {privateKey:keys.privateKey,publicKey:b64(raw),id:hex(await sha(raw)).slice(0,32),token:b64(crypto.getRandomValues(new Uint8Array(32))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')}}
export async function derivePhoneKey(phone,code,publicKey,signingKey){
  if(await identityCode(publicKey,signingKey)!==code)throw Error('The PC identity did not match its connection code. Pairing was stopped.');
  const peer=await crypto.subtle.importKey('raw',un64(publicKey),{name:'ECDH',namedCurve:'P-256'},false,[]),shared=await crypto.subtle.deriveBits({name:'ECDH',public:peer},phone.privateKey,256);
  const material=await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveKey']),info=encoder.encode('Jarvis phone v1|'+code+'|'+phone.id);
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:await sha(un64(publicKey)),info},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);return {key,info};
}
export async function seal(cipher,value,direction='phone'){const iv=crypto.getRandomValues(new Uint8Array(12)),raw=encoder.encode(JSON.stringify(value));if(raw.length>900000)throw Error('Message too large.');return {iv:b64(iv),data:b64(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(new TextDecoder().decode(cipher.info)+'|'+direction)},cipher.key,raw))}}
export async function open(cipher,box,direction='pc'){if(!box||typeof box.data!=='string'||box.data.length>1250000||un64(box.iv).length!==12)throw Error('Invalid encrypted message.');const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(box.iv),additionalData:encoder.encode(new TextDecoder().decode(cipher.info)+'|'+direction)},cipher.key,un64(box.data));return JSON.parse(new TextDecoder().decode(raw))}


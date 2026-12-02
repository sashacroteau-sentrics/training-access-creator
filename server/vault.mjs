const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const base64=buffer=>btoa(String.fromCharCode(...new Uint8Array(buffer)));
async function vaultKey(value) { if(!value)throw Error("Secure storage is unavailable.");return crypto.subtle.importKey("raw",bytes(value),"AES-GCM",false,["encrypt","decrypt"]); }
export async function seal(secret,master) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:"AES-GCM",iv},await vaultKey(master),new TextEncoder().encode(secret));
  return base64(iv)+"."+base64(data);
}
export async function unseal(value,master) {
  if(!value)return null;
  const [iv,data]=value.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(iv)},await vaultKey(master),bytes(data)));
}

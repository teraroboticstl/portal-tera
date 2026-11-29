import test from 'node:test';
import assert from 'node:assert/strict';
import {applyMemberIdentity,withMemberIdentities} from '../src/api/memberIdentity.js';
import {validateMemberPhoto,authorizeMemberPhoto} from '../api/_lib/memberPhotos.js';

test('registry name and official photo precede Google; absent photo retains Google and unlinked identity retains its name',async()=>{
 const google={id:'one',full_name:'Google name',google_avatar_url:'https://google.test/photo',avatar_url:'https://google.test/photo'};
 assert.equal(applyMemberIdentity(google,null),google);
 const identity={user_id:'one',registry_linked:true,registry_name:'Registry name',official_photo_url:'/api/media/photo_123456',membership_status:'former'};
 assert.equal(applyMemberIdentity(google,identity).avatar_url,identity.official_photo_url);
 assert.equal(applyMemberIdentity(google,{...identity,official_photo_url:null}).avatar_url,google.avatar_url);
 const profiles=await withMemberIdentities({rpc:async()=>({data:[identity]})},[google,{id:'two',full_name:'Unlinked'}]);
 assert.equal(profiles[0].full_name,'Registry name');assert.equal(profiles[1].full_name,'Unlinked');
 await assert.rejects(()=>withMemberIdentities({rpc:async()=>({error:{}})},[google]),/Não foi possível/);
});
test('official photo upload checks file signature and registry writer authorization',async()=>{
 validateMemberPhoto({mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10,0])});
 assert.throws(()=>validateMemberPhoto({mimeType:'image/png',buffer:Buffer.from('<script>')}));
 assert.throws(()=>validateMemberPhoto({mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')}));
 assert.throws(()=>validateMemberPhoto({mimeType:'image/jpeg',buffer:Buffer.alloc(4*1024*1024+1)}));
 const id='30000000-0000-4000-8000-000000000001';
 const packet={actor:'tech',action:'read',can_edit:true,record:{id}};
 await authorizeMemberPhoto({rpc:async()=>({data:packet})},'tech',id);
 for(const data of [{...packet,can_edit:false},{...packet,actor:'other'},{...packet,record:{id:'other'}}])
  await assert.rejects(()=>authorizeMemberPhoto({rpc:async()=>({data})},'tech',id));
});

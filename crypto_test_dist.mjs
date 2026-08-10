// Test the built JS directly (simulates browser)
import { loadIdentity } from "../加密通讯项目/client/src/crypto/ed25519.ts";
import { generateX25519KeyPair } from "../加密通讯项目/client/src/crypto/x25519.ts";
import { createX3DHInit, processX3DHInit, processX3DHReply } from "../加密通讯项目/client/src/crypto/x3dh.ts";
import { DoubleRatchet } from "../加密通讯项目/client/src/crypto/ratchet.ts";

globalThis.localStorage = { _data: {}, getItem(k) { return this._data[k] || null }, setItem(k, v) { this._data[k] = v }, removeItem(k) { delete this._data[k] } };

async function test() {
  // 多次测试确保一致性
  for (let round = 1; round <= 5; round++) {
    const alice = await loadIdentity();
    const bob = await loadIdentity();
    const aliceEk = generateX25519KeyPair();
    const bobEk = generateX25519KeyPair();
    const init = await createX3DHInit(alice, aliceEk);
    const { reply, ratchetParams: bobParams } = await processX3DHInit(init, bob, bobEk);
    const aliceParams = await processX3DHReply(reply, alice, aliceEk);

    const aRatch = new DoubleRatchet(aliceParams);
    const bRatch = new DoubleRatchet(bobParams);
    
    const envA = await aRatch.encrypt(new TextEncoder().encode("A" + round));
    const decB = await bRatch.decrypt(bRatch.decodeMessage(aRatch.encodeMessage(envA)));
    
    const envB = await bRatch.encrypt(new TextEncoder().encode("B" + round));
    const decA = await aRatch.decrypt(aRatch.decodeMessage(bRatch.encodeMessage(envB)));
    
    const ok = new TextDecoder().decode(decB) === "A" + round && new TextDecoder().decode(decA) === "B" + round;
    console.log("Round " + round + ":", ok ? "PASS" : "FAIL");
    if (!ok) process.exit(1);
  }
  console.log("\nALL 5 ROUNDS PASS");
}
test().catch(e => { console.error("FATAL:", e.message); process.exit(1); });

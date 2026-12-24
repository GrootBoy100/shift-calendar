// คิวส่งเวรเข้า Google Calendar เอง: จำช่วงวันที่ค้างไว้ในเครื่องจนกว่าจะส่งสำเร็จ (ไม่แตะ DOM และไม่รู้จัก Google จึงทดสอบใน Node ได้)
const join = (a, b) => !a ? b : !b ? a : { first: a.first < b.first ? a.first : b.first, last: a.last > b.last ? a.last : b.last };

/** send({first, last, token}) ต้องส่งช่วงนั้นซ้ำได้โดยไม่ซ้อน; โทเค็นอยู่ในหน่วยความจำเท่านั้น */
export function createSync({ store, send, onChange, now = Date.now, delay = 1500 }) {
  let waiting = store.get('pending'), sending = null; // ช่วงที่รอ กับช่วงที่กำลังส่ง
  let token = null, expires = 0, failed = false, running = null, timer, round = 0;
  const valid = () => !!token && now() < expires;
  const changed = () => { store.set('pending', join(waiting, sending)); onChange(); }; // ช่วงที่กำลังส่งยังนับว่าค้าง เผื่อแอปถูกปิดกลางทาง

  async function run() {
    while (waiting && valid()) {
      const mine = round;
      sending = waiting; waiting = null; failed = false; changed();
      let error = null;
      try { await send({ ...sending, token }); } catch (e) { error = e; }
      if (mine !== round) return; // ยกเลิกการเชื่อมไประหว่างส่ง
      if (error) waiting = join(waiting, sending);
      sending = null;
      if (error?.status === 401) token = null; else failed = !!error;
      changed();
      if (error) { console.warn(error); return; }
    }
  }
  const api = {
    mark(first, last) { waiting = join(waiting, { first, last }); changed(); clearTimeout(timer); timer = setTimeout(api.flush, delay); timer.unref?.(); },
    flush() { clearTimeout(timer); return running ??= run().finally(() => { running = null; if (waiting && valid() && !failed) return api.flush(); }); }, // เชื่อมใหม่ระหว่างที่รอบเก่ายังไม่จบ
    connect(t, expiresIn) { token = t; expires = now() + (expiresIn - 60) * 1000; failed = false; return api.flush(); },
    reset() { round++; clearTimeout(timer); waiting = sending = token = null; failed = false; changed(); },
    state: () => sending ? 'sending' : !waiting ? 'idle' : !valid() ? 'reconnect' : failed ? 'retry' : 'sending',
  };
  return api;
}

// Only encrypted requests are retained. Retrying preserves the original ID and ciphertext.
export class DeliveryQueue {
  constructor(saved=[]){
    if(!Array.isArray(saved)||saved.length>8)throw Error('Saved delivery queue is unavailable. Check your conversation before sending again.');
    this.items=saved.map(row=>{
      if(!row||!/^[a-f0-9]{32}$/.test(row.id)||!/^[a-f0-9]{32}$/.test(row.epoch)||!['chat','stop','screen','pause','resume'].includes(row.action)||!Number.isFinite(row.at)||!row.box||typeof row.box.iv!=='string'||typeof row.box.data!=='string'||row.box.data.length>12500)throw Error('A saved request could not be restored. Check the conversation before sending again.');
      return {...row,lastSent:0};
    });
  }
  add(row){if(this.items.length>=8||row.action==='chat'&&this.items.some(r=>r.action==='chat'))throw Error('Wait for the previous request to be confirmed.');this.items.push({...row,lastSent:0});}
  complete(id){this.items=this.items.filter(row=>row.id!==id);}
  retire(epoch,now){const old=this.items.length;this.items=this.items.filter(row=>row.epoch===epoch&&now-row.at<75&&now-row.at>=-15);return old!==this.items.length;}
  due(epoch,now){return this.items.filter(row=>row.epoch===epoch&&now-row.at<75&&now-row.lastSent>=8);}
  sent(id,now){const row=this.items.find(row=>row.id===id);if(row)row.lastSent=now;}
  saved(){return this.items.map(({lastSent,...row})=>structuredClone(row));}
  get chatPending(){return this.items.some(row=>row.action==='chat');}
}

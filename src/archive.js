// Read revision and write the replacement in the same store transaction.
export async function archive(){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('future-home-store',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('plans',{keyPath:'id'})
    req.onerror=()=>reject(req.error)
    req.onblocked=()=>reject(Error('项目库被其他窗口占用'))
    req.onsuccess=()=>resolve(req.result)
  })
  db.onversionchange=()=>db.close()
  const all=()=>new Promise((resolve,reject)=>{
    const req=db.transaction('plans').objectStore('plans').getAll()
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.updated-a.updated))
  })
  let tail=Promise.resolve()
  function write(project){
    const snapshot=structuredClone(project)
    function commit(){
      return new Promise((resolve,reject)=>{
        const tx=db.transaction('plans','readwrite')
        const store=tx.objectStore('plans')
        const req=store.get(snapshot.id)
        req.onsuccess=()=>{
          const known=project.revision||0
          if((req.result?.revision||0)!==known){tx.abort();return}
          snapshot.updated=Date.now()
          snapshot.revision=known+1
          store.put(snapshot)
        }
        tx.oncomplete=()=>{
          project.revision=snapshot.revision;project.updated=snapshot.updated
          resolve(snapshot)
        }
        tx.onabort=()=>reject(tx.error||Error('其他窗口已修改本方案，请在方案库中另存副本'))
      })
    }
    const job=tail.then(commit,commit)
    tail=job
    return job
  }
  return {all,write}
}

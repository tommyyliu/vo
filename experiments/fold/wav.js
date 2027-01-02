// Uncompressed ZIP so all playback and saving works offline.
export function wav(x){
  const a=new Uint8Array(44+2*x.length),v=new DataView(a.buffer)
  const u16=(offset,n)=>v.setUint16(offset,n,true)
  const u32=(offset,n)=>v.setUint32(offset,n,true)
  const tag=(offset,text)=>a.set(new TextEncoder().encode(text),offset)
  tag(0,'RIFF');u32(4,a.length-8);tag(8,'WAVEfmt ');u32(16,16)
  u16(20,1);u16(22,1);u32(24,24000);u32(28,48000);u16(32,2);u16(34,16)
  tag(36,'data');u32(40,a.length-44)
  x.forEach((v,i)=>u16(44+2*i,v))
  return a
}
export function pack(files){
  const le16=x=>Uint8Array.of(x,x>>>8)
  const le32=x=>Uint8Array.of(x,x>>>8,x>>>16,x>>>24)
  const crc=data=>{
    let v=-1
    for(const x of data){
      v^=x
      for(let i=0;i<8;i++)v=v&1?(v>>>1)^0xedb88320:v>>>1
    }
    return ~v
  }
  const text=s=>new TextEncoder().encode(s)
  const entries=[],central=[]
  let start=0
  for(const [name,data] of files){
    const n=text(name)
    const meta=[le16(20),le16(0),le16(0),le16(0),le16(33),le32(crc(data)),le32(data.length),le32(data.length),le16(n.length),le16(0)]
    const entry=new Blob([le32(0x04034b50),...meta,n,data])
    entries.push(entry)
    central.push(new Blob([le32(0x02014b50),le16(20),...meta,le16(0),le16(0),le16(0),le32(0),le32(start),n]))
    start+=entry.size
  }
  const dir=new Blob(central),count=le16(files.length)
  return new Blob([...entries,dir,le32(0x06054b50),le32(0),count,count,le32(dir.size),le32(start),le16(0)],{type:'application/zip'})
}

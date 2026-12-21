import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, ChevronLeft, ClipboardList, CloudOff, Coffee, FileImage, Gauge, Home, Image as ImageIcon, MapPin, Menu, Mic, Moon, Plus, Ruler, Search, Settings, Sun, Trash2, Upload, Waves, X, CheckCircle2, RotateCcw, Navigation, Archive, Edit3 } from 'lucide-react'
import { AppData, City, InstallSnapshot, Mission, MediaItem, Well, WellStatus, Meal, TravelSegment, OtherExpense, OutputType, OutputStatus } from './types'
import { findSensorBySerial, normalizeSensorSerial, SENSOR_CATALOG } from './sensorCatalog'
import { clearPendingSync, id, loadData, loadPendingSync, saveData, savePendingSync } from './store'
import { loadCloudData, syncCloudData } from './cloudStore'
import { supabase } from './supabase'
import { Empty, Modal, RowLink, Section } from './components'
import MapPicker from './MapPicker'
import WellMap from './WellMap'

const statusLabels: Record<WellStatus, string> = { not_installed: 'نصب نشده', installed: 'نصب شده', needs_followup: 'نیازمند مراجعه مجدد', completed: 'تکمیل شده', inactive: 'غیرفعال', non_installable: 'غیرقابل نصب' }
const outputTypeLabels: Record<OutputType, string> = { '4_20': '4 تا 20 mA', modbus: 'Modbus', unknown: 'فعلاً معلوم نیست' }
const outputStatusLabels: Record<OutputStatus, string> = { no_panel: 'تابلو نداشت', panel_arrived_not_installed: 'تابلو آمد ولی نصب نشد', connected_scada_not_checked: 'به تابلو وصل شد، اسکادا چک نشد', panel_and_scada_confirmed: 'تابلو و اسکادا تأیید' }
const signalTone = (n?: number) => n == null ? 'muted' : n < 50 ? 'danger' : n < 80 ? 'warn' : 'good'
const faDigits = (s: string | number) => String(s).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])
const toEnglishDigits = (s: string) => s.replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
function money(n: number) { return new Intl.NumberFormat('fa-IR').format(n) + ' تومان' }
function todayISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
function nowTime() { return new Date().toTimeString().slice(0,5) }
function jalaliParts(iso: string) { const d = new Date(`${iso}T12:00:00`); const parts = new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric'}).formatToParts(d); return { y:Number(parts.find(x=>x.type==='year')?.value), m:Number(parts.find(x=>x.type==='month')?.value), d:Number(parts.find(x=>x.type==='day')?.value) } }
function jalaliLabel(iso?: string) { if(!iso) return '-'; const p=jalaliParts(iso); return `${faDigits(p.y)}/${faDigits(String(p.m).padStart(2,'0'))}/${faDigits(String(p.d).padStart(2,'0'))}` }
function shiftISO(iso:string, days:number) { const d=new Date(`${iso}T12:00:00`); d.setDate(d.getDate()+days); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
function findJalaliMonthStart(iso:string) { const p=jalaliParts(iso); let cur=shiftISO(iso,-40); for(let i=0;i<90;i++){const x=jalaliParts(cur);if(x.y===p.y&&x.m===p.m&&x.d===1)return cur;cur=shiftISO(cur,1)} return iso }

function JalaliDatePicker({ value, onChange }: { value:string; onChange:(iso:string)=>void }) {
  const current = jalaliParts(value || todayISO())
  const [open,setOpen]=useState(false); const [monthIso,setMonthIso]=useState(value||todayISO())
  useEffect(()=>{ if(value) setMonthIso(value) },[value])
  const start=findJalaliMonthStart(monthIso); const month=jalaliParts(start)
  const monthName=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{month:'long'}).format(new Date(`${start}T12:00:00`))
  const days:string[]=[]; for(let i=0;i<31;i++){const iso=shiftISO(start,i);const p=jalaliParts(iso);if(p.y!==month.y||p.m!==month.m)break;days.push(iso)}
  const weekIndex=(new Date(`${start}T12:00:00`).getDay()+1)%7 // Saturday=0
  const prev=shiftISO(start,-1), next=shiftISO(start,days.length)
  const prevMonthStart=findJalaliMonthStart(prev), nextMonthStart=findJalaliMonthStart(next)
  return <div className="jalali-picker-wrap"><button type="button" className="date-display" onClick={()=>setOpen(v=>!v)}><span>{jalaliLabel(value||todayISO())}</span><span>▾</span></button>{open&&<div className="jalali-popover"><div className="jalali-head"><button type="button" className="icon-btn" onClick={()=>setMonthIso(prevMonthStart)}>‹</button><strong>{faDigits(month.y)} • {monthName}</strong><button type="button" className="icon-btn" onClick={()=>setMonthIso(nextMonthStart)}>›</button></div><div className="jalali-weekdays">{['ش','ی','د','س','چ','پ','ج'].map(x=><span key={x}>{x}</span>)}</div><div className="jalali-grid">{Array.from({length:weekIndex}).map((_,i)=><span key={'e'+i}/>) }{days.map(iso=>{const p=jalaliParts(iso);const selected=iso===value;return <button type="button" key={iso} className={selected?'selected':''} onClick={()=>{onChange(iso);setOpen(false)}}>{faDigits(p.d)}</button>})}</div></div>}</div>
}

function confirmDelete(message:string){return window.confirm(message)}

export default function App() {
  const [data,setData]=useState<AppData>(()=>loadData())
  const [cloudLoading,setCloudLoading]=useState(true)
  const [cloudError,setCloudError]=useState('')
  const [page,setPage]=useState<'dashboard'|'cities'|'wells'|'pipeTools'|'missions'|'reports'|'settings'>('dashboard')
  const [selectedCity,setSelectedCity]=useState<string|null>(null)
  const [selectedWell,setSelectedWell]=useState<string|null>(null)
  const [selectedMission,setSelectedMission]=useState<string|null>(null)
  const [mobileMenu,setMobileMenu]=useState(false)
  const [search,setSearch]=useState('')
  const historyReady=useRef(false)
  const skipHistoryPush=useRef(false)
  const syncQueue=useRef(Promise.resolve())
  const syncRunning=useRef(false)

  const setSyncMessage=(message:string)=>{setCloudError(message)}

  const processPendingSync=async():Promise<boolean>=>{
    const pending=await loadPendingSync()
    if(!pending){
      try{localStorage.removeItem('flowmeter-sync-pending')}catch{}
      return true
    }
    if(!navigator.onLine){
      setSyncMessage('ذخیره محلی شد ✓ — منتظر اینترنت است؛ بعد از اتصال خودکار ارسال می‌شود.')
      return false
    }
    setSyncMessage('در حال ارسال اطلاعات ذخیره‌شده به سرور…')
    try{
      await syncCloudData(pending.data)
      const verified=await loadCloudData(pending.data.theme)
      const latest=await loadPendingSync()
      if(!latest || latest.version===pending.version){
        await clearPendingSync(pending.version)
        if(latest && latest.version===pending.version){
          setData(verified)
          try{saveData(verified)}catch{}
        }
        setSyncMessage('ذخیره شد ✓ — اطلاعات روی سرور تأیید شد.')
        window.setTimeout(()=>setCloudError(''),2500)
        return true
      }
      // A newer save arrived while this one was being uploaded. Keep it in the
      // durable outbox and let the next queue turn send the newest snapshot.
      setData(latest.data)
      try{saveData(latest.data)}catch{}
      setSyncMessage('ذخیره جدیدی در صف است؛ در حال تکمیل ارسال…')
      return false
    }catch(e){
      const msg=e instanceof Error?e.message:String(e||'خطای نامشخص')
      setSyncMessage(navigator.onLine
        ? `ارسال به سرور ناموفق بود؛ اطلاعات در صف امن دستگاه باقی ماند. ${msg}`
        : 'ذخیره محلی شد ✓ — اینترنت قطع است؛ بعد از اتصال خودکار ارسال می‌شود.')
      return false
    }
  }

  const queuePendingSync=():Promise<boolean>=>{
    const job=syncQueue.current.then(async()=>{
      if(syncRunning.current)return false
      syncRunning.current=true
      try{return await processPendingSync()}
      finally{syncRunning.current=false}
    })
    syncQueue.current=job.then(()=>undefined,()=>undefined)
    return job
  }

  // Boot from the durable offline snapshot first. This is important when a
  // user saved photos/voice notes while offline: localStorage may not have room
  // for the media, but IndexedDB does.
  useEffect(()=>{
    let alive=true
    const boot=async()=>{
      const local=loadData()
      const pending=await loadPendingSync()
      if(pending){
        setData(pending.data)
        try{saveData(pending.data)}catch{}
        if(!navigator.onLine) setSyncMessage('ذخیره محلی شد ✓ — منتظر اینترنت است.')
      }
      try{
        if(pending){
          if(navigator.onLine) await queuePendingSync()
        }else{
          const cloud=await loadCloudData(local.theme)
          if(!alive)return
          const localHasData=Boolean(local.cities.length||local.wells.length||local.snapshots.length||local.missions.length)
          const cloudHasData=Boolean(cloud.cities.length||cloud.wells.length||cloud.snapshots.length||cloud.missions.length)
          if(!cloudHasData&&localHasData){
            setData(local)
            try{await savePendingSync(local)}catch{}
            await queuePendingSync()
          }else{
            setData(cloud)
            saveData(cloud)
          }
        }
      }catch(e){
        if(alive){
          const msg=e instanceof Error?e.message:String(e||'اتصال ناموفق')
          setData(pending?.data||local)
          try{saveData(pending?.data||local)}catch{}
          setSyncMessage(navigator.onLine?`اتصال به سرور برقرار نشد؛ اطلاعات این دستگاه حفظ شد. ${msg}`:'ذخیره محلی شد ✓ — منتظر اینترنت است.')
        }
      }finally{if(alive)setCloudLoading(false)}
    }
    boot()
    const onOnline=()=>{setSyncMessage('اینترنت وصل شد؛ در حال بررسی ذخیره‌های معوقه…');queuePendingSync()}
    const onOffline=()=>{setSyncMessage('آفلاین هستید؛ تغییرات جدید محلی ذخیره می‌شوند و بعداً خودکار ارسال خواهند شد.')}
    window.addEventListener('online',onOnline)
    window.addEventListener('offline',onOffline)
    const timer=window.setInterval(()=>{if(navigator.onLine)queuePendingSync()},15000)
    return()=>{alive=false;window.removeEventListener('online',onOnline);window.removeEventListener('offline',onOffline);window.clearInterval(timer)}
  },[])

  const persist=async(next:AppData)=>{
    setData(next)
    try{saveData(next)}catch(e){console.warn('local cache save failed',e)}
    // Always put the FULL snapshot into IndexedDB before attempting network
    // upload. This makes the save durable even if localStorage is full and also
    // keeps photos/voice data available for a later retry.
    try{
      await savePendingSync(next)
    }catch(e){
      const msg=e instanceof Error?e.message:String(e||'خطای نامشخص')
      setSyncMessage(`حافظه آفلاین قابل استفاده نیست: ${msg}`)
      // Still try the immediate upload so an online user is not blocked.
      try{
        await syncCloudData(next)
        const verified=await loadCloudData(next.theme)
        setData(verified);saveData(verified)
        setSyncMessage('ذخیره شد ✓ — اطلاعات روی سرور تأیید شد.')
        window.setTimeout(()=>setCloudError(''),2500)
        return true
      }catch(err){
        setSyncMessage('ذخیره کامل انجام نشد؛ اینترنت و حافظه آفلاین را بررسی کنید.')
        return false
      }
    }
    // A locally durable save counts as a successful registration even when the
    // phone is offline. The UI reports that it is waiting for upload.
    if(!navigator.onLine){
      setSyncMessage('ثبت شد ✓ — روی همین دستگاه امن ذخیره شد و با وصل شدن اینترنت خودکار ارسال می‌شود.')
      return true
    }
    setSyncMessage('ثبت شد؛ در حال تأیید ذخیره روی سرور…')
    const uploaded=await queuePendingSync()
    if(uploaded)return true
    // Offline or transient network failure: local durable save succeeded.
    return true
  }

  const routeState=()=>({flowmeter:true,page,selectedCity,selectedWell,selectedMission})
  useEffect(()=>{
    history.replaceState(routeState(),'',window.location.href)
    skipHistoryPush.current=true
    historyReady.current=true
    const onPop=()=>{
      const s=history.state
      if(!s?.flowmeter)return
      skipHistoryPush.current=true
      setPage(s.page||'dashboard')
      setSelectedCity(s.selectedCity||null)
      setSelectedWell(s.selectedWell||null)
      setSelectedMission(s.selectedMission||null)
      setMobileMenu(false)
    }
    window.addEventListener('popstate',onPop)
    return()=>window.removeEventListener('popstate',onPop)
  },[])

  useEffect(()=>{
    if(!historyReady.current)return
    if(skipHistoryPush.current){skipHistoryPush.current=false;return}
    history.pushState(routeState(),'','')
  },[page,selectedCity,selectedWell,selectedMission])

  const setPageAndClose=(key:'dashboard'|'cities'|'wells'|'pipeTools'|'missions'|'reports'|'settings')=>{
    setPage(key)
    setMobileMenu(false)
    if(key==='wells'){setSelectedWell(null);setSelectedMission(null)}
    if(key==='missions'){setSelectedMission(null);setSelectedWell(null)}
    if(key!=='wells')setSelectedWell(null)
    if(key!=='missions')setSelectedMission(null)
  }

  const setTheme=()=>persist({...data,theme:data.theme==='light'?'dark':'light'})
  const nav=[['dashboard','داشبورد',Home],['cities','شهرها',MapPin],['wells','چاه‌ها',Waves],['pipeTools','ابزار لوله',Ruler],['missions','مأموریت‌ها',ClipboardList],['reports','گزارش‌ها',Gauge],['settings','تنظیمات',Settings]] as const
  const counts=useMemo(()=>({cities:data.cities.length,wells:data.wells.length,installs:data.wells.filter(w=>w.status==='installed').length,visits:data.snapshots.filter(x=>x.type==='visit').length,missions:data.missions.length,followups:data.wells.filter(w=>w.status==='needs_followup').length}),[data])
  const totalCosts=useMemo(()=>data.missions.reduce((s,m)=>s+(m.meal?.amount||0)+m.travel.reduce((a,t)=>a+t.amount,0)+m.otherExpenses.reduce((a,t)=>a+t.amount,0),0),[data])
  const goWell=(wellId:string)=>{setSelectedWell(wellId);setSelectedCity(data.wells.find(w=>w.id===wellId)?.cityId??null);setSelectedMission(null);setPage('wells')}
  const goMission=(id:string)=>{setSelectedMission(id);setSelectedWell(null);setPage('missions')}
  const currentCity=selectedCity?data.cities.find(c=>c.id===selectedCity):undefined
  const currentWell=selectedWell?data.wells.find(w=>w.id===selectedWell):undefined
  const currentMission=selectedMission?data.missions.find(m=>m.id===selectedMission):undefined
  return <div className={`app ${data.theme}`}>
    {mobileMenu&&<button type="button" className="sidebar-backdrop" aria-label="بستن نوار ابزار" onClick={()=>setMobileMenu(false)}/>}
    <aside className={`sidebar ${mobileMenu?'open':''}`}><div className="brand"><div className="brand-mark"><Waves size={22}/></div><div><strong>FlowMeter</strong><small>Mission Manager</small></div></div><nav>{nav.map(([key,label,Icon])=><button key={key} className={page===key?'active':''} onClick={()=>setPageAndClose(key)}><Icon size={19}/><span>{label}</span></button>)}</nav><div className="sidebar-foot"><div className="storage"><span className="dot"/><span>{cloudLoading?'در حال اتصال به Supabase...':!navigator.onLine?'آفلاین — ذخیره روی دستگاه':cloudError?'در حال همگام‌سازی':'اتصال Supabase فعال'}</span><CloudOff size={15}/></div><small>نسخه 3.6</small></div></aside>
    <main className="main"><header className="topbar"><button className="icon-btn mobile-only" onClick={()=>setMobileMenu(!mobileMenu)}><Menu size={22}/></button><div className="top-search"><Search size={18}/><input placeholder="جستجوی شهر، چاه، سریال..." value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="top-actions"><button className="icon-btn" onClick={setTheme}>{data.theme==='light'?<Moon size={19}/>:<Sun size={19}/>}</button></div></header><div className="sync-banner-wrap">{cloudLoading?<div className="sync-banner loading">در حال بررسی وضعیت ذخیره‌سازی…</div>:cloudError?<div className={`sync-banner ${cloudError.includes("ناموفق")||cloudError.includes("خطا")||cloudError.includes("قابل استفاده")?"error":cloudError.includes("منتظر")||cloudError.includes("آفلاین")?"pending":"success"}`}><span>{cloudError}</span>{cloudError.includes("ناموفق")&&<button type="button" className="secondary mini-sync" onClick={()=>queuePendingSync()}>تلاش مجدد</button>}</div>:null}</div><div className="content">
      {page==='dashboard'&&<Dashboard data={data} counts={counts} totalCosts={totalCosts} goWell={goWell} goMission={goMission} setPage={setPageAndClose}/>} {page==='cities'&&<Cities data={data} persist={persist} selectedCity={selectedCity} setSelectedCity={setSelectedCity} setPage={setPageAndClose}/>} {page==='wells'&&<Wells data={data} persist={persist} city={currentCity} well={currentWell} selectedCity={selectedCity} selectedWell={selectedWell} setSelectedCity={setSelectedCity} setSelectedWell={setSelectedWell} search={search} goWell={goWell} setPage={setPageAndClose}/>} {page==='missions'&&<Missions data={data} persist={persist} mission={currentMission} selectedMission={selectedMission} setSelectedMission={setSelectedMission} goMission={goMission} goWell={goWell} setPage={setPageAndClose}/>} {page==='reports'&&<Reports data={data}/>} {page==='pipeTools'&&<PipeTools/>} {page==='settings'&&<SettingsPage data={data} persist={persist}/>}
    </div></main></div>
}

function Dashboard({data,counts,totalCosts,goWell,goMission,setPage}:{data:AppData;counts:any;totalCosts:number;goWell:(id:string)=>void;goMission:(id:string)=>void;setPage:(p:any)=>void}){
 const followups=data.wells.filter(w=>w.status==='needs_followup'); const recent=[...data.snapshots].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5)
 const cards:[[any,string,number,string]]|any=[[MapPin,'شهرها',counts.cities,'cities'],[Waves,'چاه‌ها',counts.wells,'wells'],[Gauge,'نصب‌ها',counts.installs,'wells'],[ClipboardList,'بازدیدهای مجدد',counts.visits,'wells'],[Coffee,'مأموریت‌ها',counts.missions,'missions'],[RotateCcw,'نیازمند پیگیری',counts.followups,'wells']]
 return <><div className="page-head"><div><span className="eyebrow">مدیریت عملیات میدانی</span><h1>داشبورد</h1><p>وضعیت سریع نصب‌ها، بازدیدها و مأموریت‌ها</p></div><button className="primary" onClick={()=>setPage('missions')}><Plus size={18}/> مأموریت جدید</button></div><div className="stats-grid">{cards.map(([Icon,label,val,target]:any)=>{const I=Icon;return <button key={label} className="stat stat-button" onClick={()=>setPage(target)}><div className="stat-icon"><I size={20}/></div><span>{label}</span><strong>{val}</strong></button>})}</div>
 <div className="dashboard-grid"><Section title="چاه‌های نیازمند مراجعه مجدد" subtitle="آخرین وضعیت ثبت‌شده"><div className="card-list">{followups.length?followups.map(w=><RowLink key={w.id} title={w.name} meta={`${w.code} • ${data.cities.find(c=>c.id===w.cityId)?.name||''}`} onClick={()=>goWell(w.id)}/>):<Empty title="موردی برای پیگیری نیست" text="همه چاه‌ها وضعیت عادی دارند."/>}</div></Section><Section title="آخرین فعالیت‌ها" subtitle="نصب و مراجعه‌ها"><div className="card-list">{recent.map(s=>{const w=data.wells.find(x=>x.id===s.wellId);return <RowLink key={s.id} title={`${s.type==='installation'?'نصب اولیه':'مراجعه مجدد'} • ${w?.name||''}`} meta={`${jalaliLabel(s.date)} • Signal ${s.signalQuality??'-'}% • Flow ${s.flow??'-'} L/s`} onClick={()=>goWell(s.wellId)}/>})}</div></Section></div>
 <Section title="نمای کلی هزینه مأموریت‌ها" subtitle="جمع کل ثبت‌شده"><div className="cost-hero"><div><span>کل هزینه‌ها</span><strong>{money(totalCosts)}</strong></div><button className="secondary" onClick={()=>setPage('reports')}>مشاهده گزارش‌ها</button></div></Section>
 <Section title="مأموریت‌های اخیر" subtitle="برای مشاهده جزئیات انتخاب کنید"><div className="table-wrap"><table><thead><tr><th>تاریخ</th><th>عنوان</th><th>شهر</th><th>چاه‌ها</th><th>هزینه</th></tr></thead><tbody>{data.missions.slice(-5).reverse().map(m=><tr key={m.id} onClick={()=>goMission(m.id)}><td>{jalaliLabel(m.date)}</td><td>{m.title}</td><td>{data.cities.find(c=>c.id===m.cityId)?.name}</td><td>{m.wellIds.length}</td><td>{money((m.meal?.amount||0)+m.travel.reduce((a,t)=>a+t.amount,0)+m.otherExpenses.reduce((a,t)=>a+t.amount,0))}</td></tr>)}</tbody></table>{!data.missions.length&&<Empty title="هنوز مأموریتی ثبت نشده" text="از دکمه مأموریت جدید شروع کنید."/>}</div></Section></>
}

function Cities({data,persist,selectedCity,setSelectedCity,setPage}:any){const[add,setAdd]=useState(false);const[edit,setEdit]=useState<City|null>(null);const[q,setQ]=useState('');const list=data.cities.filter((c:City)=>c.name.includes(q));const save=(name:string,description:string,city?:City)=>{const next=[...data.cities];if(city){const i=next.findIndex(x=>x.id===city.id);next[i]={...city,name,description}}else next.push({id:id(),name,description,createdAt:new Date().toISOString()});persist({...data,cities:next});setAdd(false);setEdit(null)}
 const removeCity=(c:City)=>{const wellCount=data.wells.filter((w:Well)=>w.cityId===c.id).length;const missionCount=data.missions.filter((m:Mission)=>m.cityId===c.id).length;if(wellCount>0){alert(`این شهر ${faDigits(wellCount)} چاه دارد؛ ابتدا چاه‌های آن را حذف یا جابه‌جا کنید.`);return}if(!confirmDelete(`شهر «${c.name}» حذف شود؟${missionCount?' مأموریت‌های این شهر بدون شهر باقی می‌مانند.':''}`))return;const missions=data.missions.map((m:Mission)=>m.cityId===c.id?{...m,cityId:''}:m);persist({...data,cities:data.cities.filter((x:City)=>x.id!==c.id),missions})}
 return <><div className="page-head"><div><span className="eyebrow">موقعیت‌های پروژه</span><h1>شهرها</h1><p>هر شهر مجموعه‌ای از چاه‌ها و مأموریت‌ها را در خود دارد.</p></div><button className="primary" onClick={()=>setAdd(true)}><Plus size={18}/> افزودن شهر</button></div><div className="toolbar"><div className="top-search compact"><Search size={17}/><input placeholder="جستجوی شهر..." value={q} onChange={e=>setQ(e.target.value)}/></div></div><div className="city-grid">{list.map((c:City)=><div className="city-card" key={c.id}><div className="city-head"><div className="city-icon"><MapPin size={20}/></div><div className="card-actions"><button className="icon-btn" onClick={()=>setEdit(c)}>✎</button><button className="icon-btn danger" onClick={()=>removeCity(c)}><Trash2 size={15}/></button></div></div><h3>{c.name}</h3><p>{c.description||'بدون توضیحات'}</p><div className="city-meta"><span>{data.wells.filter((w:Well)=>w.cityId===c.id).length} چاه</span><span>{data.missions.filter((m:Mission)=>m.cityId===c.id).length} مأموریت</span></div><button className="secondary full" onClick={()=>{setSelectedCity(c.id);setPage('wells')}}>ورود به چاه‌ها <ChevronLeft size={17}/></button></div>)}{!list.length&&<Empty title="شهری پیدا نشد"/>}</div>{(add||edit)&&<Modal title={edit?'ویرایش شهر':'افزودن شهر'} onClose={()=>{setAdd(false);setEdit(null)}}><CityForm initial={edit} onSave={(n,d)=>save(n,d,edit||undefined)}/></Modal>}</>}
function CityForm({initial,onSave}:{initial?:City|null;onSave:(n:string,d:string)=>void}){const[n,setN]=useState(initial?.name||'');const[d,setD]=useState(initial?.description||'');return <div className="form"><label>نام شهر<input value={n} onChange={e=>setN(e.target.value)} autoFocus/></label><label>توضیحات<textarea value={d} onChange={e=>setD(e.target.value)} rows={4}/></label><div className="modal-actions"><button className="primary" disabled={!n.trim()} onClick={()=>onSave(n.trim(),d.trim())}>ذخیره</button></div></div>}

function Wells({data,persist,city,well,selectedCity,selectedWell,setSelectedCity,setSelectedWell,search,goWell,setPage}:any){
 const [navOpen,setNavOpen]=useState(false);
 const[addWell,setAddWell]=useState(false);const[editWell,setEditWell]=useState(false);const[showInstall,setShowInstall]=useState(false);const[showVisit,setShowVisit]=useState(false);const[detail,setDetail]=useState<InstallSnapshot|null>(null);const[editingSnapshot,setEditingSnapshot]=useState<InstallSnapshot|null>(null)
 const cityWells=data.wells.filter((w:Well)=>(!selectedCity||w.cityId===selectedCity)&&(!search||w.name.includes(search)||w.code.toLowerCase().includes(search.toLowerCase())));const snapshots=data.snapshots.filter((s:InstallSnapshot)=>s.wellId===selectedWell).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));const selectCity=(v:string)=>{setSelectedCity(v);setSelectedWell(null)}
 const add=(name:string,code:string,cityId:string,status:WellStatus)=>{persist({...data,wells:[...data.wells,{id:id(),cityId,name,code,status,createdAt:new Date().toISOString()}]});setAddWell(false)}
 const closeSnapshotEditor=()=>{setShowInstall(false);setShowVisit(false);setEditingSnapshot(null)}
 const openNewVisit=()=>{setEditingSnapshot(null);setShowVisit(true)}
 const openEditSnapshot=(s:InstallSnapshot)=>{setEditingSnapshot(s);if(s.type==='installation')setShowInstall(true);else setShowVisit(true)}
 const saveSnapshot=async(s:Omit<InstallSnapshot,'id'|'createdAt'|'wellId'>)=>{
   const existingInstallation=data.snapshots.find(x=>x.wellId===selectedWell&&x.type==='installation')
   const targetId=editingSnapshot?.id || (s.type==='installation'?existingInstallation?.id:undefined)
   const existing=targetId?data.snapshots.find(x=>x.id===targetId):undefined
   const snap:InstallSnapshot={...s,id:existing?.id||id(),createdAt:existing?.createdAt||new Date().toISOString(),wellId:selectedWell}
   const nextSnaps=existing?data.snapshots.map(x=>x.id===existing.id?snap:x):[...data.snapshots,snap]
   const nextWells=data.wells.map((w:Well)=>w.id===selectedWell?{...w,status:w.status==='non_installable'?'non_installable':(s.followUp?'needs_followup':'installed'),location:s.latitude!=null&&s.longitude!=null?{latitude:s.latitude,longitude:s.longitude,accuracy:s.accuracy}:w.location}:w)
   const ok=await persist({...data,snapshots:nextSnaps,wells:nextWells});if(ok)closeSnapshotEditor()
 }
 const updateWell=(name:string,code:string,cityId:string,status:WellStatus)=>{persist({...data,wells:data.wells.map((w:Well)=>w.id===selectedWell?{...w,name,code,cityId,status}:w)});setEditWell(false);setSelectedCity(cityId)}
 const removeWell=(w:Well)=>{const missionCount=data.missions.filter((m:Mission)=>m.wellIds.includes(w.id)).length;if(!confirmDelete(`چاه «${w.name}» و تمام نصب/بازدیدهای آن حذف شود؟${missionCount?` این چاه از ${faDigits(missionCount)} مأموریت نیز حذف می‌شود.`:''}`))return;persist({...data,wells:data.wells.filter((x:Well)=>x.id!==w.id),snapshots:data.snapshots.filter((s:InstallSnapshot)=>s.wellId!==w.id),missions:data.missions.map((m:Mission)=>m.wellIds.includes(w.id)?{...m,wellIds:m.wellIds.filter((wid:string)=>wid!==w.id)}:m)});setSelectedWell(null)}
 const deleteSnapshot=async(s:InstallSnapshot)=>{
   if(!confirmDelete(`${s.type==='installation'?'نصب اولیه':'مراجعه مجدد'} مورخ ${jalaliLabel(s.date)} حذف شود؟ عکس‌ها و ویس‌های همین رکورد هم حذف خواهند شد.`))return
   const remaining=data.snapshots.filter((x:InstallSnapshot)=>x.id!==s.id)
   const remainingForWell=remaining.filter((x:InstallSnapshot)=>x.wellId===s.wellId).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt))
   const latest=remainingForWell[0]
   const nextWells=data.wells.map((w:Well)=>w.id!==s.wellId?w:{...w,status:w.status==='non_installable'?'non_installable':latest?(latest.followUp?'needs_followup':'installed'):'not_installed',location:latest&&latest.latitude!=null&&latest.longitude!=null?{latitude:latest.latitude,longitude:latest.longitude,accuracy:latest.accuracy}:latest? w.location:undefined})
   const ok=await persist({...data,snapshots:remaining,wells:nextWells});if(ok){if(detail?.id===s.id)setDetail(null);if(editingSnapshot?.id===s.id)closeSnapshotEditor()}
 }
 if(!selectedWell)return <><div className="page-head"><div><span className="eyebrow">ساختار پروژه</span><h1>چاه‌ها</h1><p>شهر را انتخاب کنید یا «همه» را بزنید تا چاه‌ها روی نقشه نمایش داده شوند.</p></div></div><div className="city-tabs"><button className={!selectedCity?'active':''} onClick={()=>selectCity('')}>همه<span>{data.wells.length}</span></button>{data.cities.map((c:City)=><button key={c.id} className={selectedCity===c.id?'active':''} onClick={()=>selectCity(c.id)}>{c.name}<span>{data.wells.filter((w:Well)=>w.cityId===c.id).length}</span></button>)}</div><Section title="نقشه چاه‌ها" subtitle={selectedCity?`موقعیت چاه‌های ${city?.name||''}`:'موقعیت همه چاه‌های ثبت‌شده'}><WellMap wells={cityWells} cities={data.cities} onWellClick={goWell}/></Section><div className="well-grid">{cityWells.map((w:Well)=><WellCard key={w.id} well={w} city={data.cities.find((c:City)=>c.id===w.cityId)} onClick={()=>goWell(w.id)} onDelete={()=>removeWell(w)}/>)}</div><button className="floating-add" onClick={()=>setAddWell(true)}><Plus size={22}/></button>{addWell&&<Modal title="افزودن چاه" onClose={()=>setAddWell(false)}><WellForm cities={data.cities} initialCityId={selectedCity||undefined} onSave={add}/></Modal>}</>
 return <><div className="breadcrumb"><button type="button" onClick={()=>{setSelectedWell(null);setPage('wells')}}>چاه‌ها</button><ChevronLeft size={16}/><button type="button" onClick={()=>{setSelectedCity(city?.id||selectedCity||'');setSelectedWell(null);setPage('wells')}}>{city?.name||'شهر'}</button><ChevronLeft size={16}/><strong>{well.name}</strong></div><div className="page-head"><div><div className="eyebrow">{well.code}</div><h1>{well.name}</h1><p>{city?.name} • وضعیت: <span className={`status ${well.status}`}>{statusLabels[well.status]}</span></p></div><div className="head-actions"><button className="secondary" onClick={()=>setEditWell(true)}>✎ ویرایش چاه / شهر</button><button className="secondary" onClick={openNewVisit}><Plus size={18}/> مراجعه مجدد</button><button className="primary" onClick={()=>{setEditingSnapshot(snapshots.find(s=>s.type==='installation')||null);setShowInstall(true)}}>{snapshots.some(s=>s.type==='installation')?'ویرایش نصب اولیه':'ثبت نصب اولیه'}</button><button className="icon-btn danger" onClick={()=>removeWell(well)}><Trash2 size={17}/></button></div></div>
 <div className="well-detail-grid"><section className="detail-card"><div className="detail-title"><MapPin size={19}/> موقعیت ثبت‌شده</div>{well.location?<><div className="coords"><span>Latitude<strong>{well.location.latitude.toFixed(6)}</strong></span><span>Longitude<strong>{well.location.longitude.toFixed(6)}</strong></span><span>Accuracy<strong>{well.location.accuracy?`${well.location.accuracy.toFixed(1)} m`:'-'}</strong></span></div><MapPicker lat={well.location.latitude} lng={well.location.longitude} editable={false} onChange={()=>{}}/><div className="nav-button-group"><button type="button" className="secondary navigation-btn" onClick={()=>setNavOpen(true)}><Navigation size={17}/> انتخاب مسیریاب</button><button type="button" className="secondary navigation-btn" onClick={()=>{const q=`${well.location!.latitude},${well.location!.longitude}`;window.location.href=`geo:${q}?q=${q}(${encodeURIComponent(well.name)})`}}><MapPin size={17}/> مسیریابی سریع در گوشی</button></div></>:<Empty icon={<MapPin/>} title="موقعیت ثبت نشده" text="در اولین نصب، GPS را دریافت و تأیید کنید."/>}</section><section className="detail-card"><div className="detail-title"><Waves size={19}/> آخرین وضعیت فنی</div>{snapshots.length?<SnapshotSummary snapshot={snapshots[0]}/>:<Empty icon={<Gauge/>} title="هنوز نصب یا بازدید ثبت نشده"/>}</section></div>
 <>{navOpen&&well.location&&<Modal title="مسیریابی" onClose={()=>setNavOpen(false)}><div className="form"><p className="muted-text">مسیریاب موردنظر را انتخاب کنید:</p><div className="nav-options"><a className="secondary full" href={`https://www.google.com/maps/dir/?api=1&destination=${well.location.latitude},${well.location.longitude}`} target="_blank" rel="noreferrer" onClick={()=>setNavOpen(false)}>Google Maps</a><a className="secondary full" href={`https://waze.com/ul?ll=${well.location.latitude}%2C${well.location.longitude}&navigate=yes`} target="_blank" rel="noreferrer" onClick={()=>setNavOpen(false)}>Waze</a><a className="secondary full" href={`https://maps.apple.com/?daddr=${well.location.latitude},${well.location.longitude}`} target="_blank" rel="noreferrer" onClick={()=>setNavOpen(false)}>Apple Maps</a></div></div></Modal>}</>
 <Section title="تاریخچه نصب و بازدید" subtitle="هر مراجعه رکورد مستقل دارد و می‌توانید همان رکورد را ویرایش یا حذف کنید."><div className="timeline">{snapshots.map((s,i)=><div className="timeline-item" key={s.id}><div className="timeline-dot"/><div className="timeline-card"><div className="timeline-head"><div><strong>{s.type==='installation'?'نصب اولیه':'مراجعه مجدد'}</strong><span className="timeline-date">{jalaliLabel(s.date)}</span></div><div className="timeline-actions"><button type="button" className="icon-btn" title="ویرایش" onClick={()=>openEditSnapshot(s)}><Edit3 size={15}/></button><button type="button" className="icon-btn danger" title="حذف" onClick={()=>deleteSnapshot(s)}><Trash2 size={15}/></button></div></div><div className="chips"><span className={`chip ${signalTone(s.signalQuality)}`}>کیفیت {s.signalQuality??'-'}%</span><span className={`chip ${signalTone(s.signalPower)}`}>قدرت {s.signalPower??'-'}%</span><span className="chip">Path {s.soundPath||'-'}</span><span className="chip">Flow {s.flow??'-'} L/s</span><span className="chip">خروجی {outputTypeLabels[s.outputType||'unknown']}</span><span className="chip">{outputStatusLabels[s.outputStatus||'no_panel']}</span></div><p>{s.notes||'بدون توضیحات برای این مراجعه'}</p>{s.voices.length>0&&<div className="voice-list inline-voices">{s.voices.map(v=><div className="voice-row" key={v.id}><Mic size={15}/><span>{v.name}</span><AudioPlayer file={v}/></div>)}</div>}<button className="text-btn" onClick={()=>setDetail(s)}>مشاهده جزئیات</button>{i===0&&snapshots[1]&&<Comparison current={s} previous={snapshots[1]}/>}</div></div>)}</div></Section>
 {(showInstall||showVisit)&&<Modal title={showVisit?(editingSnapshot?'ویرایش مراجعه مجدد':'ثبت مراجعه مجدد'):(editingSnapshot?'ویرایش نصب اولیه':snapshots.some(s=>s.type==='installation')?'ویرایش نصب اولیه':'ثبت نصب اولیه')} onClose={closeSnapshotEditor} wide><SnapshotForm previous={editingSnapshot||(!editingSnapshot&&showVisit?snapshots[0]:snapshots.find(s=>s.type==='installation'))} defaultType={showVisit?'visit':'installation'} well={well} editing={Boolean(editingSnapshot)} onSave={saveSnapshot}/></Modal>}{detail&&<Modal title={`${detail.type==='installation'?'جزئیات نصب اولیه':'جزئیات مراجعه مجدد'} • ${jalaliLabel(detail.date)}`} onClose={()=>setDetail(null)} wide><SnapshotDetail snapshot={detail}/></Modal>}{editWell&&<Modal title="ویرایش چاه" onClose={()=>setEditWell(false)}><WellForm cities={data.cities} initial={well} onSave={updateWell}/></Modal>}</>}
function WellCard({well,city,onClick,onDelete}:{well:Well;city?:City;onClick:()=>void;onDelete?:()=>void}){return <div className="well-card"><button className="well-card-hit" onClick={onClick}><div className="well-card-top"><div className="well-icon"><Waves size={20}/></div><span className={`status ${well.status}`}>{statusLabels[well.status]}</span></div><h3>{well.name}</h3><p>{well.code} • {city?.name}</p><div className="well-card-bottom"><span>{well.location?'📍 موقعیت ثبت شده':'📍 بدون موقعیت'}</span><ChevronLeft size={18}/></div></button>{onDelete&&<button className="icon-btn danger well-card-delete" onClick={e=>{e.stopPropagation();onDelete()}}><Trash2 size={15}/></button>}</div>}
function WellForm({onSave,cities,initial,initialCityId}:{onSave:(n:string,c:string,cityId:string,status:WellStatus)=>void;cities:City[];initial?:Well;initialCityId?:string}){const[n,setN]=useState(initial?.name||'');const[c,setC]=useState(initial?.code||'');const[cityId,setCityId]=useState(initial?.cityId||initialCityId||cities[0]?.id||'');const[status,setStatus]=useState<WellStatus>(initial?.status||'not_installed');return <div className="form"><label>نام چاه<input value={n} onChange={e=>setN(e.target.value)}/></label><label>کد چاه<input value={c} onChange={e=>setC(e.target.value)}/></label><label>شهر چاه<select value={cityId} onChange={e=>setCityId(e.target.value)}>{cities.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}</select></label><label>وضعیت چاه<select value={status} onChange={e=>setStatus(e.target.value as WellStatus)}><option value="not_installed">نصب نشده</option><option value="installed">نصب شده</option><option value="needs_followup">نیازمند مراجعه مجدد</option><option value="completed">تکمیل شده</option><option value="inactive">غیرفعال</option><option value="non_installable">غیرقابل نصب</option></select></label><div className="modal-actions"><button className="primary" disabled={!n.trim()||!cityId} onClick={()=>onSave(n.trim(),c.trim(),cityId,status)}>{initial?'ذخیره تغییرات':'افزودن چاه'}</button></div></div>}

function OutputFields({outputType,outputStatus,output4,output20,setOutputType,setOutputStatus,setOutput4,setOutput20}:{outputType:OutputType;outputStatus:OutputStatus;output4:string;output20:string;setOutputType:(v:OutputType)=>void;setOutputStatus:(v:OutputStatus)=>void;setOutput4:(v:string)=>void;setOutput20:(v:string)=>void}){
 return <>
   <label>نوع خروجی<select value={outputType} onChange={e=>setOutputType(e.target.value as OutputType)}><option value="4_20">4 تا 20 mA</option><option value="modbus">Modbus</option><option value="unknown">فعلاً معلوم نیست</option></select></label>
   <label>وضعیت خروجی<select value={outputStatus} onChange={e=>setOutputStatus(e.target.value as OutputStatus)}><option value="no_panel">تابلو نداشت</option><option value="panel_arrived_not_installed">تابلو آمد ولی نصب نشد</option><option value="connected_scada_not_checked">به تابلو وصل شد، اسکادا چک نشد</option><option value="panel_and_scada_confirmed">تابلو و اسکادا تأیید</option></select></label>
   {outputType==='4_20'&&<><label>مقدار اختصاص‌یافته به 4 mA<input inputMode="decimal" value={output4} onChange={e=>setOutput4(toEnglishDigits(e.target.value))}/></label><label>مقدار اختصاص‌یافته به 20 mA<input inputMode="decimal" value={output20} onChange={e=>setOutput20(toEnglishDigits(e.target.value))}/></label></>}
 </>
}

function SnapshotSummary({snapshot:s}:{snapshot:InstallSnapshot}){const outputType=s.outputType||'unknown';const outputStatus=s.outputStatus||'no_panel';const sensorInfo=findSensorBySerial(s.sensorSerial);const dt=s.dtNs??sensorInfo?.dtNs;const sensorLength=s.sensorLengthM??sensorInfo?.lengthM;return <><div className="metric-grid"><Metric label="Signal Quality" value={s.signalQuality!=null?`${s.signalQuality}%`:'-'} tone={signalTone(s.signalQuality)}/><Metric label="Signal Power" value={s.signalPower!=null?`${s.signalPower}%`:'-'} tone={signalTone(s.signalPower)}/><Metric label="Sound Path" value={s.soundPath||'-'}/><Metric label="Flow" value={s.flow!=null?`${s.flow} L/s`:'-'} tone={signalTone(s.signalPower)}/></div><div className="spec-grid"><span>جنس لوله<strong>{s.pipeMaterial||'-'}</strong></span><span>قطر<strong>{s.pipeDiameter!=null?<bdi>{s.pipeDiameter} mm</bdi>:'-'}</strong></span><span>ضخامت<strong>{s.pipeThickness!=null?<bdi>{s.pipeThickness} mm</bdi>:'-'}</strong></span><span>Lining<strong>{s.liningThickness!=null?<bdi>{s.liningThickness} mm</bdi>:'-'}</strong></span><span>Transmitter<strong dir="ltr">{s.transmitterSerial||'-'}</strong></span><span>Sensor<strong dir="ltr">{normalizeSensorSerial(s.sensorSerial)||'-'}</strong></span><span>dt (ns)<strong>{dt!=null?<bdi>{dt}</bdi>:'-'}</strong></span><span>Length (m)<strong>{sensorLength!=null?<bdi>{sensorLength}</bdi>:'-'}</strong></span><span>خروجی<strong>{outputTypeLabels[outputType]}</strong></span><span>وضعیت خروجی<strong>{outputStatusLabels[outputStatus]}</strong></span>{outputType==='4_20'&&<><span>مقدار متناظر 4 mA<strong>{s.output4Value!=null?<bdi>{s.output4Value}</bdi>:'0'}</strong></span><span>مقدار متناظر 20 mA<strong>{s.output20Value!=null?<bdi>{s.output20Value}</bdi>:'-'}</strong></span></>}</div>{sensorInfo?.dtNsAlternatives?.length?<div className="notice sensor-data-warning">شناسه این سنسور در جدول مرجع با دو مقدار dt ثبت شده است: {sensorInfo.dtNs} و {sensorInfo.dtNsAlternatives.join(' و ')} ns؛ مقدار نمایش‌داده‌شده از ردیف اول ({sensorInfo.dtNs} ns) است.</div>:null}</>}
function Metric({label,value,tone}:{label:string;value:string;tone?:string}){return <div className={`metric ${tone||''}`}><span>{label}</span><strong>{value}</strong></div>}
function Comparison({current,previous}:{current:InstallSnapshot;previous:InstallSnapshot}){const currentOutput=current.outputType||'unknown';const previousOutput=previous.outputType||'unknown';const rows:any[]=[['کیفیت سیگنال',previous.signalQuality,current.signalQuality],['قدرت سیگنال',previous.signalPower,current.signalPower],['Flow',previous.flow,current.flow],['Sound Path',previous.soundPath,current.soundPath],['خروجی',outputTypeLabels[previousOutput],outputTypeLabels[currentOutput]],['وضعیت خروجی',outputStatusLabels[previous.outputStatus||'no_panel'],outputStatusLabels[current.outputStatus||'no_panel']],['مقدار 4 mA',previous.output4Value,current.output4Value],['مقدار 20 mA',previous.output20Value,current.output20Value],['Transmitter',previous.transmitterSerial,current.transmitterSerial],['Sensor',previous.sensorSerial,current.sensorSerial]];return <div className="comparison"><div className="comparison-title">مقایسه آخرین مراجعه با مراجعه قبلی</div>{rows.map(r=><div className="comparison-row" key={r[0]}><span>{r[0]}</span><span>{r[1]??'-'}</span><strong>{r[2]??'-'} {r[1]===r[2]?'':typeof r[1]==='number'&&typeof r[2]==='number'?`(${(r[2]-r[1]>=0?'+':'')+(r[2]-r[1])})`:'• تغییر'}</strong></div>)}</div>}

function SnapshotDetail({snapshot:s}:{snapshot:InstallSnapshot}){return <div className="detail-modal-grid"><Section title={s.type==='installation'?'توضیحات نصب اولیه':'توضیحات این مراجعه'}><div className="detail-text">{s.notes||'توضیحی برای این رکورد ثبت نشده است.'}</div></Section><Section title="اطلاعات فنی"><SnapshotSummary snapshot={s}/></Section><Section title={`عکس‌های ${s.type==='installation'?'نصب اولیه':'این مراجعه'} (${s.photos.length})`}><MediaGallery items={s.photos}/></Section><Section title={`ویس‌های ${s.type==='installation'?'نصب اولیه':'این مراجعه'} (${s.voices.length})`}><MediaGallery items={s.voices} audio/></Section></div>}

async function downloadMedia(f:MediaItem){
  if(f.dataUrl){const a=document.createElement('a');a.href=f.dataUrl;a.download=f.name;a.click();return}
  if(f.storagePath){
    const {data,error}=await supabase.storage.from('flowmeter-files').download(f.storagePath)
    if(!error&&data){
      const u=URL.createObjectURL(data);const a=document.createElement('a');a.href=u;a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);return
    }
  }
  if(f.url){try{const response=await fetch(f.url);if(!response.ok)throw new Error();const blob=await response.blob();const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);return}catch{}}
  alert('دانلود فایل ممکن نشد.')
}
function AudioPlayer({file}:{file:MediaItem}){
 const [src,setSrc]=useState(file.url||file.dataUrl||'')
 const [loading,setLoading]=useState(false)
 const [error,setError]=useState(false)
 const objectUrlRef=useRef<string|null>(null)
 useEffect(()=>()=>{if(objectUrlRef.current)URL.revokeObjectURL(objectUrlRef.current)},[])
 const recover=async()=>{
   if(!file.storagePath||loading)return
   setLoading(true);setError(false)
   try{
     const {data,error}=await supabase.storage.from('flowmeter-files').download(file.storagePath)
     if(error)throw error
     const u=URL.createObjectURL(data)
     if(objectUrlRef.current)URL.revokeObjectURL(objectUrlRef.current)
     objectUrlRef.current=u;setSrc(u)
   }catch{setError(true)}finally{setLoading(false)}
 }
 return <div className="audio-player"><audio controls preload="metadata" src={src} onError={recover}/>{loading&&<small className="muted-text">در حال آماده‌سازی ویس…</small>}{error&&<small className="muted-text">پخش ویس ممکن نشد؛ دانلود را امتحان کنید.</small>}</div>
}
function MediaGallery({items,audio=false}:{items:MediaItem[];audio?:boolean}){if(!items.length)return <Empty icon={audio?<Mic/>:<ImageIcon/>} title={audio?'ویسی ثبت نشده':'عکسی ثبت نشده'}/>;return <div className={audio?'voice-list':'media-gallery'}>{items.map(f=>audio?<div className="voice-row" key={f.id}><Mic size={17}/><span>{f.name}</span><AudioPlayer file={f}/><button className="secondary" type="button" onClick={()=>downloadMedia(f)}>دانلود</button></div>:<div className="gallery-card" key={f.id}><a className="gallery-item" href={f.url||f.dataUrl} target="_blank" rel="noreferrer"><img src={f.url||f.dataUrl} alt={f.name}/></a><button className="secondary media-download" type="button" onClick={()=>downloadMedia(f)}>دانلود</button></div>)}</div>}


const PIPE_SPECS: Record<string, { diameter:number; label:string; thicknesses:{label:string; value:number}[] }[]> = {
  Steel: [
    ['10.3','1.73'],['13.7','2.24'],['17.1','2.31'],['21.3','2.77'],['26.7','2.87'],['33.4','3.38'],
    ['42.2','3.56'],['48.3','3.68'],['60.3','3.91'],['73','5.16'],['88.9','5.49'],['101.6','5.74'],
    ['114.3','6.02'],['141.3','6.55'],['168.3','7.11'],['219.1','8.18'],['273.1','9.27'],['323.9','9.53'],
    ['355.6','9.53'],['406.4','9.53'],['457.2','9.53'],['508','9.53'],['559','9.53'],['610','9.53'],
    ['660','9.53'],['711','9.53'],['762','9.53'],['813','9.53'],['884','9.53'],['914','9.53'],['965','9.53'],
    ['1016','9.53'],['1067','9.53'],['1118','9.53'],['1168','9.53'],['1219','9.53']
  ].map(([diameter,thickness],i)=>({diameter:Number(diameter),label:`NPS ${['1/8','1/4','3/8','1/2','3/4','1','1-1/4','1-1/2','2','2-1/2','3','3-1/2','4','5','6','8','10','12','14','16','18','20','22','24','26','28','30','32','34','36','38','40','42','44','46','48'][i]} • ${diameter} mm`,thicknesses:[{label:`STD • ${thickness} mm`,value:Number(thickness)}]})),
  'Ductile Iron': [
    [118,4.4,5,6],[170,4.5,5,6],[222,4.7,5,6.3],[274,5.3,5.5,6.8],[326,5.6,6.2,7.2],
    [378,6,6.3,7.7],[429,6.3,6.5,8.1],[480,6.6,6.9,8.6],[532,7,7.5,9],[635,7.7,8.7,9.9]
  ].map(([d,p,k7,k9])=>({diameter:Number(d),label:`${d} mm`,thicknesses:[{label:`P • ${p} mm`,value:Number(p)},{label:`K7 • ${k7} mm`,value:Number(k7)},{label:`K9 • ${k9} mm`,value:Number(k9)}]})),
  HDPE: [
    [20,1.6,1.6,1.6,1.6,1.9,2.3,2.8],[25,1.6,1.6,1.6,1.9,2.3,2.8,3.5],[32,1.6,1.6,1.9,2.4,2.9,3.6,4.4],
    [40,1.6,1.9,2.4,3,3.7,4.5,5.5],[50,2,2.4,3,3.7,4.6,5.6,6.9],[63,2.4,3,3.8,4.7,5.8,7.1,8.6],
    [75,2.9,3.6,4.5,5.5,6.8,8.4,10.3],[90,3.5,4.3,5.4,6.6,8.2,10.1,12.3],[110,4.3,5.3,6.6,8.1,10,12.3,15.1],
    [125,4.8,6,7.4,9.2,11.4,14,17.1],[140,5.4,6.7,8.3,10.3,12.7,15.7,19.2],[160,6.2,7.7,9.5,11.8,14.6,17.9,21.9],
    [180,6.9,8.6,10.7,13.3,16.4,20.1,24.6],[200,7.7,9.6,11.9,14.7,18.2,22.4,27.3],[225,8.6,10.8,13.4,16.6,20.5,25.1,30.8],
    [250,9.6,11.9,14.8,18.4,22.7,27.9,34.2],[280,10.7,13.4,16.6,20.6,25.4,31.3,38.3],[315,12.1,15,18.7,23.2,28.6,35.2,43],
    [355,13.6,16.9,21.1,26.1,32.2,39.6,48.5],[400,15.3,19.1,23.7,29.4,36.3,44.7,54.6],
    [450,17.2,21.5,26.7,33.1,40.9,50.3,61.5],[500,19.1,23.9,29.6,36.8,45.4,55.8],
    [560,21.4,26.7,33.2,41.2,50.8],[630,24.1,30,37.2,46.3,57.2],[710,27.2,33.9,42.1,52.2],
    [800,30.6,38.1,47.4,58.8],[900,34.4,42.9,53.5],[1000,38.2,47.7,59.3]
  ].map(r=>({diameter:Number(r[0]),label:`${r[0]} mm`,thicknesses:r.slice(1).map((v,i)=>({label:`SDR${[26,21,17,13.6,11,9,7.4][i]} • PN${[6.3,8,10,12.5,16,20,25][i]} • ${v} mm`,value:Number(v)}))}))
}

function PipeSpecFields({material,diameter,thickness,setMaterial,setDiameter,setThickness}:{material:string;diameter:string;thickness:string;setMaterial:(v:string)=>void;setDiameter:(v:string)=>void;setThickness:(v:string)=>void}){
  const [manualDiameter,setManualDiameter]=useState(false)
  const [manualThickness,setManualThickness]=useState(false)
  const specs=PIPE_SPECS[material]||[]
  const selected=specs.find(x=>String(x.diameter)===diameter)
  useEffect(()=>{ if(!manualThickness && selected && !selected.thicknesses.some(x=>String(x.value)===thickness)) setThickness(String(selected.thicknesses[0]?.value||'')) },[selected?.diameter,material,manualThickness])
  useEffect(()=>{ if(material==='Other'){setManualDiameter(true);setManualThickness(true)} },[material])
  const chooseMaterial=(v:string)=>{setMaterial(v);setDiameter('');setThickness('');setManualDiameter(v==='Other');setManualThickness(v==='Other')}
  return <>
    <label>جنس لوله<select value={material} onChange={e=>chooseMaterial(e.target.value)}>
      <option value="Steel">Steel</option><option value="Ductile Iron">Ductile Iron</option><option value="HDPE">Polyethylene</option><option value="Other">Other</option>
    </select></label>
    <label>قطر لوله (mm)
      {!manualDiameter && specs.length ? <select value={diameter} onChange={e=>{setDiameter(e.target.value);setManualThickness(false)}}>
        <option value="">انتخاب قطر</option>{specs.map(x=><option key={x.diameter} value={x.diameter}>{x.label}</option>)}
      </select> : <input inputMode="decimal" value={diameter} onChange={e=>setDiameter(toEnglishDigits(e.target.value))}/>}
      {material!=='Other'&&<button type="button" className="field-toggle" onClick={()=>{setManualDiameter(v=>!v);if(!manualDiameter)setDiameter('')}}>{manualDiameter?'انتخاب از جدول':'ورود دستی'}</button>}
    </label>
    <label>ضخامت لوله (mm)
      {!manualThickness && selected?.thicknesses?.length ? <select value={thickness} onChange={e=>setThickness(e.target.value)}>
        <option value="">انتخاب ضخامت</option>{selected.thicknesses.map((x,i)=><option key={`${x.value}-${i}`} value={x.value}>{x.label}</option>)}
      </select> : <input inputMode="decimal" value={thickness} onChange={e=>setThickness(toEnglishDigits(e.target.value))}/>}
      {material!=='Other'&&<button type="button" className="field-toggle" onClick={()=>setManualThickness(v=>!v)}>{manualThickness?'انتخاب استاندارد':'ورود دستی'}</button>}
    </label>
  </>
}

function PipeTools(){
 const [material,setMaterial]=useState('Steel')
 const [diameter,setDiameter]=useState('')
 const [thickness,setThickness]=useState('')
 const [circumference,setCircumference]=useState('')
 const [circumferenceUnit,setCircumferenceUnit]=useState<'mm'|'cm'>('mm')
 const circumferenceValue=Number(toEnglishDigits(circumference))
 const circumferenceMm=circumferenceValue>0?circumferenceValue*(circumferenceUnit==='cm'?10:1):0
 const calculatedDiameter=circumferenceMm>0?circumferenceMm/Math.PI:0
 const selectedSpec=(PIPE_SPECS[material]||[]).find(x=>String(x.diameter)===diameter)
 const selectedThickness=selectedSpec?.thicknesses.find(x=>String(x.value)===thickness)
 const numberFormat=(value:number, digits=2)=>new Intl.NumberFormat('fa-IR',{maximumFractionDigits:digits}).format(value)
 return <>
  <div className="page-head"><div><span className="eyebrow">ابزارهای فنی</span><h1>ابزار لوله</h1><p>انتخاب استاندارد لوله و محاسبه قطر از روی محیط، بدون ثبت اطلاعات در چاه.</p></div></div>
  <Section title="انتخاب مشخصات لوله" subtitle="ابتدا جنس لوله، سپس قطر و ضخامت‌های موجود برای همان قطر را انتخاب کنید.">
   <div className="form pipe-tools-form">
    <div className="form-grid pipe-tools-fields">
     <PipeSpecFields material={material} diameter={diameter} thickness={thickness} setMaterial={setMaterial} setDiameter={setDiameter} setThickness={setThickness}/>
    </div>
    {diameter&&thickness&&<div className="pipe-selection-summary"><strong>مشخصات انتخاب‌شده</strong><span>{material==='HDPE'?'Polyethylene':material==='Ductile Iron'?'Ductile Iron':material==='Steel'?'Steel':'Other'}</span><span>قطر: {faDigits(diameter)} mm</span><span>ضخامت: {faDigits(thickness)} mm</span>{selectedThickness&&<small>{selectedThickness.label}</small>}</div>}
   </div>
  </Section>
  <Section title="محاسبه قطر از روی محیط" subtitle="محیط خارجی لوله را اندازه‌گیری و وارد کنید؛ قطر از رابطه محیط تقسیم بر عدد π محاسبه می‌شود.">
   <div className="pipe-calculator">
    <label>محیط اندازه‌گیری‌شده
     <div className="pipe-circumference-input"><input type="text" inputMode="decimal" placeholder="مثلاً ۳۱۴" value={circumference} onChange={e=>setCircumference(toEnglishDigits(e.target.value))}/><select value={circumferenceUnit} onChange={e=>setCircumferenceUnit(e.target.value as 'mm'|'cm')}><option value="mm">میلی‌متر (mm)</option><option value="cm">سانتی‌متر (cm)</option></select></div>
    </label>
    <div className="pipe-calculator-result">
     <span>قطر محاسبه‌شده</span>
     {calculatedDiameter>0?<><strong>{numberFormat(calculatedDiameter)} mm</strong><small>معادل {numberFormat(calculatedDiameter/25.4,3)} اینچ</small></>:<strong className="pipe-result-placeholder">پس از وارد کردن محیط نمایش داده می‌شود</strong>}
    </div>
   </div>
   <div className="notice pipe-calculator-note">این محاسبه با فرض مقطع دایره‌ای انجام می‌شود. برای اندازه‌گیری محیط خارجی، قطر خروجی نیز قطر خارجی لوله است.</div>
  </Section>
 </>
}

function SensorSerialField({value,onChange}:{value:string;onChange:(value:string)=>void}){
 const initial=normalizeSensorSerial(value)
 const [mode,setMode]=useState<'catalog'|'manual'>(()=>initial&&!findSensorBySerial(initial)?'manual':'catalog')
 const [query,setQuery]=useState(initial.replace(/^TM/,''))
 const [open,setOpen]=useState(false)
 const selected=findSensorBySerial(value)
 const digits=toEnglishDigits(query).replace(/\D/g,'')
 const matches=SENSOR_CATALOG.filter(item=>!digits||item.serial.slice(2).includes(digits)).slice(0,12)
 const choose=(serial:string)=>{onChange(serial);setQuery(serial.slice(2));setOpen(false)}
 return <label className="sensor-field">Serial سنسور
  {mode==='catalog'?<>
   <div className="sensor-search-area"><div className="sensor-search-shell"><span>TM</span><input type="text" inputMode="numeric" pattern="[0-9]*" placeholder="بخشی از شماره را وارد کنید" value={query} onFocus={()=>setOpen(true)} onChange={e=>{const q=toEnglishDigits(e.target.value).replace(/\D/g,'');setQuery(q);setOpen(true);if(normalizeSensorSerial(q)!==normalizeSensorSerial(value))onChange('')}}/><Search size={16}/></div>
   {open&&<div className="sensor-search-results" role="listbox">{matches.length?matches.map(item=><button type="button" key={item.serial} className={normalizeSensorSerial(value)===item.serial?'selected':''} onClick={()=>choose(item.serial)}><strong dir="ltr">{item.serial}</strong><small>dt: {item.dtNs} ns{item.lengthM != null ? ` • Length: ${item.lengthM} m` : ' • طول ثبت نشده'}</small></button>):<div className="sensor-no-results">شناسه‌ای با این بخش پیدا نشد؛ می‌توانید شماره را دستی وارد کنید.</div>}</div>}</div>
   <button type="button" className="field-toggle" onClick={()=>{setMode('manual');setOpen(false)}}>ورود دستی</button>
  </>:<>
   <div className="sensor-manual-shell"><span>TM</span><input type="text" inputMode="numeric" pattern="[0-9]*" placeholder="فقط بخش عددی سریال" value={normalizeSensorSerial(value).replace(/^TM/,'')} onChange={e=>onChange(normalizeSensorSerial(e.target.value))}/></div>
   <small className="sensor-help">پیشوند TM به‌صورت خودکار به سریال اضافه می‌شود.</small>
   <button type="button" className="field-toggle" onClick={()=>{setMode('catalog');setQuery(normalizeSensorSerial(value).replace(/^TM/,''));setOpen(true)}}>انتخاب از فهرست سنسورها</button>
  </>}
  {value&&<div className="sensor-selection-summary"><bdi dir="ltr">{normalizeSensorSerial(value)}</bdi>{selected&&<span>dt: {selected.dtNs} ns{selected.lengthM != null ? ` • Length: ${selected.lengthM} m` : ' • طول ثبت نشده'}</span>}</div>}
  {selected?.dtNsAlternatives?.length&&<div className="notice sensor-data-warning">توجه: برای این شناسه در جدول دو مقدار dt ثبت شده است: {selected.dtNs} و {selected.dtNsAlternatives.join(' و ')} ns. فعلاً مقدار ردیف اول ({selected.dtNs} ns) استفاده می‌شود.</div>}
 </label>
}

function SnapshotForm({previous,defaultType,well,editing,onSave}:{previous?:InstallSnapshot;defaultType:'installation'|'visit';well:Well;editing?:boolean;onSave:(s:Omit<InstallSnapshot,'id'|'createdAt'|'wellId'>)=>void}){
 const[date,setDate]=useState(previous?.date||todayISO());const[lat,setLat]=useState<number|undefined>(previous?.latitude??well.location?.latitude);const[lng,setLng]=useState<number|undefined>(previous?.longitude??well.location?.longitude);const[acc,setAcc]=useState<number|undefined>(previous?.accuracy??well.location?.accuracy);const[material,setMaterial]=useState(previous?.pipeMaterial||'Steel');const[diameter,setDiameter]=useState(previous?.pipeDiameter?.toString()||'');const[thickness,setThickness]=useState(previous?.pipeThickness?.toString()||'');const[lining,setLining]=useState(previous?.liningThickness?.toString()||'');const[quality,setQuality]=useState(editing?previous?.signalQuality?.toString()||'100':'100');const[power,setPower]=useState(previous?.signalPower?.toString()||'');const[path,setPath]=useState<'Z'|'V'>(previous?.soundPath||'V');const[tx,setTx]=useState(previous?.transmitterSerial||'');const[sensor,setSensor]=useState(normalizeSensorSerial(previous?.sensorSerial||''));const[flow,setFlow]=useState(previous?.flow?.toString()||'');const[outputType,setOutputType]=useState<OutputType>(previous?.outputType||'unknown');const[outputStatus,setOutputStatus]=useState<OutputStatus>(previous?.outputStatus||'no_panel');const[output4,setOutput4]=useState(previous?.output4Value?.toString()??'0');const[output20,setOutput20]=useState(previous?.output20Value?.toString()??'');const[notes,setNotes]=useState(previous&&(editing||defaultType==='installation')?previous.notes:'');const[photos,setPhotos]=useState<MediaItem[]>(previous&&editing?previous.photos:[]);const[voices,setVoices]=useState<MediaItem[]>(previous&&editing?previous.voices:[]);const[followUp,setFollowUp]=useState(previous?.followUp??(well.status==='needs_followup'));const[recording,setRecording]=useState(false);const[mediaRecorder,setMediaRecorder]=useState<MediaRecorder|null>(null)
 const gps=()=>navigator.geolocation?.getCurrentPosition(p=>{setLat(p.coords.latitude);setLng(p.coords.longitude);setAcc(p.coords.accuracy)},()=>alert('دسترسی به موقعیت مکانی ممکن نشد.'))
 const addPhoto=(files:FileList|null)=>{Array.from(files||[]).forEach(file=>{const r=new FileReader();r.onload=()=>{const img=new Image();img.onload=()=>{const max=1800,scale=Math.min(1,max/Math.max(img.width,img.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));const ctx=canvas.getContext('2d');if(!ctx){setPhotos(v=>[...v,{id:id(),name:file.name,type:'photo',dataUrl:String(r.result),mimeType:file.type,createdAt:new Date().toISOString()}]);return}ctx.drawImage(img,0,0,canvas.width,canvas.height);const dataUrl=canvas.toDataURL('image/jpeg',0.82);setPhotos(v=>[...v,{id:id(),name:file.name.replace(/\.[^.]+$/,'')+'.jpg',type:'photo',dataUrl,mimeType:'image/jpeg',createdAt:new Date().toISOString()}])};img.src=String(r.result)};r.readAsDataURL(file)})}
 const startRec=async()=>{try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:true})
  const preferred=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'].find(t=>typeof MediaRecorder!=='undefined'&&MediaRecorder.isTypeSupported?.(t))
  const rec=preferred?new MediaRecorder(stream,{mimeType:preferred}):new MediaRecorder(stream)
  const chunks:BlobPart[]=[]
  rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
  rec.onstop=()=>{
    const mime=rec.mimeType||'audio/webm'
    const blob=new Blob(chunks,{type:mime})
    const ext=mime.includes('mp4')?'m4a':mime.includes('ogg')?'ogg':'webm'
    const r=new FileReader()
    r.onload=()=>setVoices(v=>[...v,{id:id(),name:`ویس ${new Date().toLocaleTimeString('fa-IR')}.${ext}`,type:'audio',dataUrl:String(r.result),mimeType:mime,createdAt:new Date().toISOString()}])
    r.readAsDataURL(blob)
    stream.getTracks().forEach(t=>t.stop())
  }
  rec.start();setMediaRecorder(rec);setRecording(true)
 }catch{alert('دسترسی به میکروفون ممکن نشد.')}}
 const stopRec=()=>{mediaRecorder?.stop();setMediaRecorder(null);setRecording(false)}
 const chosenSensor=findSensorBySerial(sensor)
 const samePreviousSensor=normalizeSensorSerial(previous?.sensorSerial||'')===normalizeSensorSerial(sensor)
 const save=()=>onSave({type:defaultType,date,latitude:lat,longitude:lng,accuracy:acc,pipeMaterial:material,pipeDiameter:Number(diameter)||undefined,pipeThickness:Number(thickness)||undefined,liningThickness:Number(lining)||undefined,signalQuality:Number(quality)||100,signalPower:Number(power)||undefined,soundPath:path,outputType,outputStatus,output4Value:outputType==='4_20'?(Number.isFinite(Number(output4))?Number(output4):0):undefined,output20Value:outputType==='4_20'&&output20.trim()!==''?Number(output20):undefined,transmitterSerial:tx,sensorSerial:normalizeSensorSerial(sensor),dtNs:chosenSensor?.dtNs??(samePreviousSensor?previous?.dtNs:undefined),sensorLengthM:chosenSensor?.lengthM??(samePreviousSensor?previous?.sensorLengthM:undefined),flow:Number(flow)||undefined,notes,photos,voices,followUp})
 return <div className="wizard"><div className="notice">{editing?'این رکورد در حال ویرایش است و با ثبت نهایی همان سابقه به‌روزرسانی می‌شود.':defaultType==='installation'&&previous?'نصب اولیه قبلاً ثبت شده؛ با ثبت نهایی همین رکورد به‌روزرسانی می‌شود و نصب اولیه جدید ساخته نمی‌شود.':'مقادیر فنی نصب/مراجعه قبلی برای راحتی نمایش داده شده‌اند؛ توضیحات، عکس‌ها و ویس‌های این مراجعه جداگانه ثبت می‌شوند.'}</div><div className="form-grid"><label>تاریخ ثبت<JalaliDatePicker value={date} onChange={setDate}/></label><div className="full-span"><div className="inline-head"><span>موقعیت GPS</span><button type="button" className="secondary" onClick={gps}><MapPin size={17}/> دریافت موقعیت فعلی</button></div><MapPicker lat={lat} lng={lng} editable onChange={(a,b)=>{setLat(a);setLng(b)}}/><div className="coords small"><span>Latitude<strong>{lat?.toFixed(6)||'-'}</strong></span><span>Longitude<strong>{lng?.toFixed(6)||'-'}</strong></span><span>Accuracy<strong>{acc?`${acc.toFixed(1)} m`:'-'}</strong></span></div><div className="notice success"><CheckCircle2 size={15}/> موقعیت با ثبت نهایی ذخیره می‌شود.</div></div><PipeSpecFields material={material} diameter={diameter} thickness={thickness} setMaterial={setMaterial} setDiameter={setDiameter} setThickness={setThickness}/><label>ضخامت Lining (mm)<input inputMode="decimal" value={lining} onChange={e=>setLining(e.target.value)}/></label><label>کیفیت سیگنال (%)<input min="0" max="100" inputMode="numeric" value={quality} onChange={e=>setQuality(toEnglishDigits(e.target.value))}/></label><label>قدرت سیگنال (%)<input min="0" max="100" inputMode="numeric" value={power} onChange={e=>setPower(toEnglishDigits(e.target.value))}/></label><label>Sound Path<select value={path} onChange={e=>setPath(e.target.value as 'Z'|'V')}><option>V</option><option>Z</option></select></label><label>Serial ترنسمیتر<input type="number" inputMode="numeric" value={tx} onChange={e=>setTx(e.target.value)}/></label><SensorSerialField value={sensor} onChange={setSensor}/><label>Flow (L/s)<input inputMode="decimal" value={flow} onChange={e=>setFlow(toEnglishDigits(e.target.value))}/></label><OutputFields outputType={outputType} outputStatus={outputStatus} output4={output4} output20={output20} setOutputType={setOutputType} setOutputStatus={setOutputStatus} setOutput4={setOutput4} setOutput20={setOutput20}/><label className="full-span">توضیحات {defaultType==='installation'?'نصب اولیه':'این مراجعه'}<textarea rows={5} value={notes} onChange={e=>setNotes(e.target.value)} placeholder={defaultType==='installation'?'توضیحات نصب اولیه، مشکل، اقدام انجام‌شده و نتیجه...':'توضیحات مخصوص این مراجعه مجدد، مشکل، اقدام انجام‌شده و نتیجه...'}/></label><div className="full-span followup-box"><label className="check"><input type="checkbox" checked={followUp} onChange={e=>setFollowUp(e.target.checked)}/><span><strong>این چاه نیازمند پیگیری و مراجعه مجدد است</strong><small>با فعال‌کردن، چاه در بخش «نیازمند پیگیری» داشبورد نمایش داده می‌شود.</small></span></label></div><div className="full-span upload-box"><div className="inline-head"><span>عکس‌های {defaultType==='installation'?'نصب اولیه':'این مراجعه'}</span><div className="head-actions"><label className="secondary file-btn"><ImageIcon size={17}/> انتخاب از گالری<input type="file" accept="image/*" multiple hidden onChange={e=>addPhoto(e.target.files)}/></label><label className="secondary file-btn"><Camera size={17}/> دوربین<input type="file" accept="image/*" capture="environment" multiple hidden onChange={e=>addPhoto(e.target.files)}/></label></div></div><div className="thumbs">{photos.map(p=><div className="thumb" key={p.id}><img src={p.url||p.dataUrl} alt={p.name}/><button type="button" onClick={()=>setPhotos(v=>v.filter(x=>x.id!==p.id))}>×</button></div>)}</div></div><div className="full-span upload-box"><div className="inline-head"><span>Voice Notes — {defaultType==='installation'?'نصب اولیه':'این مراجعه'}</span><button type="button" className={`secondary ${recording?'recording':''}`} onClick={recording?stopRec:startRec}>{recording?<><X size={17}/> توقف ضبط</>:<><Mic size={17}/> ضبط ویس</>}</button></div><div className="voice-list">{voices.map(v=><div className="voice-row" key={v.id}><Mic size={17}/><span>{v.name}</span><audio controls src={v.url||v.dataUrl}/><button type="button" className="icon-btn" onClick={()=>setVoices(vs=>vs.filter(x=>x.id!==v.id))}>×</button></div>)}</div></div></div><div className="modal-actions"><button type="button" className="primary" onClick={save}>{editing?'ذخیره تغییرات':'ثبت نهایی'}</button></div></div>
}

function Missions({data,persist,mission,selectedMission,setSelectedMission,goMission,goWell,setPage}:any){const[add,setAdd]=useState(false);const[editMission,setEditMission]=useState(false);const saveMission=(m:Mission)=>{persist({...data,missions:data.missions.some((x:Mission)=>x.id===m.id)?data.missions.map((x:Mission)=>x.id===m.id?m:x):[...data.missions,m]});setAdd(false);setEditMission(false);setSelectedMission(m.id)}
 const removeMission=(m:Mission,ev?:any)=>{ev?.stopPropagation();if(!confirmDelete(`مأموریت «${m.title}» حذف شود؟ تمام هزینه‌ها و عکس‌های آن نیز حذف می‌شوند.`))return false;persist({...data,missions:data.missions.filter((x:Mission)=>x.id!==m.id)});return true}
 if(!selectedMission)return <><div className="page-head"><div><span className="eyebrow">سفرهای کاری</span><h1>مأموریت‌ها</h1><p>غذا و رفت‌وآمد در سطح مأموریت ثبت می‌شوند، نه در سطح چاه.</p></div><button className="primary" onClick={()=>setAdd(true)}><Plus size={18}/> مأموریت جدید</button></div><div className="mission-grid">{data.missions.map((m:Mission)=><div className="mission-card" key={m.id}><button className="mission-card-hit" onClick={()=>goMission(m.id)}><div className="mission-head"><span>{jalaliLabel(m.date)}</span><span className="mission-status">{m.status==='done'?'انجام شده':m.status==='in_progress'?'در حال انجام':m.status==='planned'?'برنامه‌ریزی شده':'لغو شده'}</span></div><h3>{m.title}</h3><p>{data.cities.find((c:City)=>c.id===m.cityId)?.name} • {m.wellIds.length} چاه</p><strong>{money((m.meal?.amount||0)+m.travel.reduce((a,t)=>a+t.amount,0)+m.otherExpenses.reduce((a,t)=>a+t.amount,0))}</strong></button><button className="icon-btn danger mission-card-delete" onClick={e=>removeMission(m,e)}><Trash2 size={15}/></button></div>)}{!data.missions.length&&<Empty icon={<ClipboardList/>} title="هنوز مأموریتی ثبت نشده" text="مأموریت روزانه خود را ثبت کنید."/>}</div>{add&&<Modal title="مأموریت جدید" onClose={()=>setAdd(false)} wide><MissionForm data={data} onSave={saveMission}/></Modal>}</>
 const city=data.cities.find((c:City)=>c.id===mission.cityId);const wells=data.wells.filter((w:Well)=>mission.wellIds.includes(w.id));const total=(mission.meal?.amount||0)+mission.travel.reduce((a:number,t:any)=>a+t.amount,0)+mission.otherExpenses.reduce((a:number,t:any)=>a+t.amount,0);const update=(next:Mission)=>persist({...data,missions:data.missions.map((m:Mission)=>m.id===next.id?next:m)})
 return <><MissionDetail data={data} mission={mission} city={city} wells={wells} total={total} update={update} back={()=>{setSelectedMission(null);setPage('missions')}} goWell={goWell} onEdit={()=>setEditMission(true)} onDelete={()=>{if(removeMission(mission))setSelectedMission(null)}}/><>{editMission&&<Modal title="ویرایش اطلاعات مأموریت" onClose={()=>setEditMission(false)} wide><MissionForm data={data} initial={mission} onSave={saveMission}/></Modal>}</></>
}

function MissionDetail({data,mission,city,wells,total,update,back,goWell,onEdit,onDelete}:{data:AppData;mission:Mission;city?:City;wells:Well[];total:number;update:(m:Mission)=>void;back:()=>void;goWell:(id:string)=>void;onEdit:()=>void;onDelete:()=>void}){
 const[openPanel,setOpenPanel]=useState<'meal'|'travel'|'other'|'wells'|null>(null)
 const updateWells=(wellIds:string[])=>update({...mission,wellIds})
 const saveMeal=(meal:Meal)=>update({...mission,meal})
 const saveTravel=(travel:TravelSegment[])=>update({...mission,travel})
 const saveOther=(otherExpenses:OtherExpense[])=>update({...mission,otherExpenses})
 return <><div className="breadcrumb"><button type="button" onClick={back}>مأموریت‌ها</button><ChevronLeft size={16}/><strong>{mission.title}</strong></div><div className="page-head"><div><div className="eyebrow">{jalaliLabel(mission.date)}</div><h1>{mission.title}</h1><p>{city?.name} • {mission.startTime} تا {mission.endTime}</p></div><div className="head-actions"><div className="cost-pill">{money(total)}</div><button className="secondary" onClick={onEdit}>✎ ویرایش مأموریت</button><button className="icon-btn danger" onClick={onDelete}><Trash2 size={17}/></button></div></div>
 <div className="mission-summary-grid">
  <button type="button" className="summary-box" onClick={()=>setOpenPanel('wells')}><Waves size={20}/><span>چاه‌ها</span><strong>{faDigits(wells.length)}</strong></button>
  <button type="button" className="summary-box" onClick={()=>setOpenPanel('meal')}><Coffee size={20}/><span>غذا</span><strong>{money(mission.meal?.amount||0)}</strong></button>
  <button type="button" className="summary-box" onClick={()=>setOpenPanel('travel')}><MapPin size={20}/><span>رفت‌وآمد</span><strong>{money(mission.travel.reduce((a,t)=>a+t.amount,0))}</strong></button>
  <button type="button" className="summary-box" onClick={()=>setOpenPanel('other')}><FileImage size={20}/><span>سایر هزینه‌ها</span><strong>{money(mission.otherExpenses.reduce((a,t)=>a+t.amount,0))}</strong></button>
 </div>
 {openPanel==='wells'&&<Modal title="چاه‌های این مأموریت" onClose={()=>setOpenPanel(null)}><MissionWellsPanel data={data} mission={mission} onSave={ids=>{updateWells(ids);setOpenPanel(null)}} goWell={goWell}/></Modal>}
 {openPanel==='meal'&&<Modal title="غذا" onClose={()=>setOpenPanel(null)}><MealPanel mission={mission} onSave={m=>{saveMeal(m);setOpenPanel(null)}}/></Modal>}
 {openPanel==='travel'&&<Modal title="رفت‌وآمد" onClose={()=>setOpenPanel(null)} wide><TravelPanel mission={mission} onSave={t=>{saveTravel(t);setOpenPanel(null)}}/></Modal>}
 {openPanel==='other'&&<Modal title="سایر هزینه‌ها" onClose={()=>setOpenPanel(null)} wide><OtherPanel mission={mission} onSave={o=>{saveOther(o);setOpenPanel(null)}}/></Modal>}
 </>
}

function MissionWellsPanel({data,mission,onSave,goWell}:{data:AppData;mission:Mission;onSave:(ids:string[])=>void;goWell:(id:string)=>void}){
 const[cityId,setCityId]=useState(mission.cityId||data.cities[0]?.id||'');const[selected,setSelected]=useState<string[]>(mission.wellIds)
 const cityWells=data.wells.filter(w=>w.cityId===cityId)
 return <div className="form"><label>شهر<select value={cityId} onChange={e=>setCityId(e.target.value)}>{data.cities.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="check-grid">{cityWells.map(w=><label className="check" key={w.id}><input type="checkbox" checked={selected.includes(w.id)} onChange={e=>setSelected(v=>e.target.checked?[...v,w.id]:v.filter(x=>x!==w.id))}/><span>{w.name}</span><small>{w.code}</small></label>)}{!cityWells.length&&<Empty title="چاهی در این شهر ثبت نشده"/>}</div>{selected.length>0&&<div className="selected-wells"><strong className="muted-text">چاه‌های انتخاب‌شده</strong>{data.wells.filter(w=>selected.includes(w.id)).map(w=><button type="button" className="selected-well clickable" key={w.id} onClick={()=>goWell(w.id)}><Waves size={17}/><span>{w.name}</span><small>{w.code}</small><ChevronLeft size={15}/></button>)}</div>}<div className="modal-actions"><button className="primary" onClick={()=>onSave(selected)}>ذخیره چاه‌ها</button></div></div>
}

function MealPanel({mission,onSave}:{mission:Mission;onSave:(m:Meal)=>void}){
 const[meal,setMeal]=useState<Meal>(mission.meal||{id:id(),missionId:mission.id,title:'غذا',amount:0,vendor:'',notes:'',files:[]})
 const addFiles=(files:FileList|null)=>Array.from(files||[]).forEach(file=>{const r=new FileReader();r.onload=()=>setMeal(v=>({...v,files:[...v.files,{id:id(),name:file.name,type:'receipt',dataUrl:String(r.result),createdAt:new Date().toISOString()}]}));r.readAsDataURL(file)})
 return <div className="expense-editor"><label>مبلغ غذا (تومان)<input inputMode="numeric" value={meal.amount||''} onChange={e=>setMeal({...meal,amount:Number(toEnglishDigits(e.target.value))||0})}/></label><MediaUpload title="عکس رسید و فاکتور غذا" items={meal.files} onAdd={addFiles} onRemove={idv=>setMeal(v=>({...v,files:v.files.filter(x=>x.id!==idv)}))}/><div className="modal-actions"><button className="primary" onClick={()=>onSave(meal)}>ذخیره غذا</button></div></div>
}

function TravelPanel({mission,onSave}:{mission:Mission;onSave:(t:TravelSegment[])=>void}){
 const[travel,setTravel]=useState<TravelSegment[]>(mission.travel)
 const addTravel=()=>setTravel(v=>[...v,{id:id(),missionId:mission.id,origin:'',destination:'',vehicle:'Snapp / Taxi',amount:0,dateTime:new Date().toISOString(),notes:'',files:[]}])
 const addFiles=(tid:string,files:FileList|null)=>Array.from(files||[]).forEach(file=>{const r=new FileReader();r.onload=()=>setTravel(v=>v.map(t=>t.id===tid?{...t,files:[...t.files,{id:id(),name:file.name,type:'screenshot',dataUrl:String(r.result),createdAt:new Date().toISOString()}]}:t));r.readAsDataURL(file)})
 return <div className="expense-list"><div className="inline-head"><span/><button className="secondary" onClick={addTravel}><Plus size={16}/> مسیر جدید</button></div>{travel.map((t,i)=><div className="expense-editor" key={t.id}><div className="expense-editor-head"><strong>مسیر {faDigits(i+1)}</strong><button className="icon-btn" onClick={()=>setTravel(v=>v.filter(x=>x.id!==t.id))}>×</button></div><div className="form-grid"><label>مبدأ<input value={t.origin} onChange={e=>setTravel(v=>v.map(x=>x.id===t.id?{...x,origin:e.target.value}:x))}/></label><label>مقصد<input value={t.destination} onChange={e=>setTravel(v=>v.map(x=>x.id===t.id?{...x,destination:e.target.value}:x))}/></label><label>مبلغ (تومان)<input inputMode="numeric" value={t.amount||''} onChange={e=>setTravel(v=>v.map(x=>x.id===t.id?{...x,amount:Number(toEnglishDigits(e.target.value))||0}:x))}/></label></div><MediaUpload title="عکس‌های این مسیر / اسنپ" items={t.files} onAdd={f=>addFiles(t.id,f)} onRemove={idv=>setTravel(v=>v.map(x=>x.id===t.id?{...x,files:x.files.filter(f=>f.id!==idv)}:x))}/></div>)}{!travel.length&&<Empty icon={<MapPin/>} title="هنوز مسیری ثبت نشده"/>}<div className="modal-actions"><button className="primary" onClick={()=>onSave(travel)}>ذخیره رفت‌وآمد</button></div></div>
}

function OtherPanel({mission,onSave}:{mission:Mission;onSave:(o:OtherExpense[])=>void}){
 const[other,setOther]=useState<OtherExpense[]>(mission.otherExpenses)
 const addOther=()=>setOther(v=>[...v,{id:id(),missionId:mission.id,title:'',amount:0,notes:'',files:[]}])
 const addFiles=(oid:string,files:FileList|null)=>Array.from(files||[]).forEach(file=>{const r=new FileReader();r.onload=()=>setOther(v=>v.map(o=>o.id===oid?{...o,files:[...o.files,{id:id(),name:file.name,type:'photo',dataUrl:String(r.result),createdAt:new Date().toISOString()}]}:o));r.readAsDataURL(file)})
 return <div className="expense-list"><div className="inline-head"><span/><button className="secondary" onClick={addOther}><Plus size={16}/> هزینه جدید</button></div>{other.map((o,i)=><div className="expense-editor" key={o.id}><div className="expense-editor-head"><strong>هزینه {faDigits(i+1)}</strong><button className="icon-btn" onClick={()=>setOther(v=>v.filter(x=>x.id!==o.id))}>×</button></div><div className="form-grid"><label>عنوان هزینه<input placeholder="مثلاً خرید ابزار" value={o.title} onChange={e=>setOther(v=>v.map(x=>x.id===o.id?{...x,title:e.target.value}:x))}/></label><label>مبلغ (تومان)<input inputMode="numeric" value={o.amount||''} onChange={e=>setOther(v=>v.map(x=>x.id===o.id?{...x,amount:Number(toEnglishDigits(e.target.value))||0}:x))}/></label></div><MediaUpload title="عکس‌های این هزینه" items={o.files} onAdd={f=>addFiles(o.id,f)} onRemove={idv=>setOther(v=>v.map(x=>x.id===o.id?{...x,files:x.files.filter(f=>f.id!==idv)}:x))}/></div>)}{!other.length&&<Empty title="هزینه دیگری ثبت نشده"/>}<div className="modal-actions"><button className="primary" onClick={()=>onSave(other)}>ذخیره سایر هزینه‌ها</button></div></div>
}

function isImageFile(f:MediaItem){if(f.type==='audio')return false;if(f.dataUrl?.startsWith('data:image'))return true;return Boolean((f.url||f.dataUrl||'').match(/\.(png|jpe?g|gif|webp|bmp)(\?|$)/i))}
function MediaUpload({title,items,onAdd,onRemove}:{title:string;items:MediaItem[];onAdd:(f:FileList|null)=>void;onRemove:(id:string)=>void}){
 const[preview,setPreview]=useState<MediaItem|null>(null)
 return <div className="upload-box mission-upload"><div className="inline-head"><span>{title}</span><label className="secondary file-btn"><Upload size={16}/> انتخاب فایل<input type="file" accept="image/*,application/pdf" multiple hidden onChange={e=>onAdd(e.target.files)}/></label></div><div className="mission-files-grid">{items.map(f=>{const src=f.url||f.dataUrl;const image=isImageFile(f);return <div className="mission-file-card" key={f.id}><button type="button" className="mission-file-preview" onClick={()=>image&&src&&setPreview(f)}>{image&&src?<img src={src} alt={f.name}/>:<FileImage size={26}/>}</button><span className="mission-file-name">{f.name}</span><div className="mission-file-actions"><button type="button" className="icon-btn" title="دانلود" onClick={()=>downloadMedia(f)}><Upload size={14} style={{transform:'rotate(180deg)'}}/></button><button type="button" className="icon-btn danger" title="حذف" onClick={()=>onRemove(f.id)}>×</button></div></div>})}</div>{!items.length&&<div className="muted-text">فایلی اضافه نشده</div>}{preview&&<Modal title={preview.name} onClose={()=>setPreview(null)}><img className="preview-full" src={preview.url||preview.dataUrl} alt={preview.name}/><div className="modal-actions"><button className="primary" onClick={()=>downloadMedia(preview)}>دانلود</button></div></Modal>}</div>
}

function MissionForm({data,onSave,initial}:{data:AppData;onSave:(m:Mission)=>void;initial?:Mission}){const[date,setDate]=useState(initial?.date||todayISO());const[cityId,setCityId]=useState(initial?.cityId||data.cities[0]?.id||'');const[title,setTitle]=useState(initial?.title||'ماموریت نصب فلومتر');const[start,setStart]=useState(initial?.startTime||nowTime());const[end,setEnd]=useState(initial?.endTime||'');const[notes,setNotes]=useState(initial?.notes||'');const[status,setStatus]=useState<Mission['status']>(initial?.status||'in_progress');const[selected,setSelected]=useState<string[]>(initial?.wellIds||[]);return <div className="form"><div className="form-grid"><label>تاریخ<JalaliDatePicker value={date} onChange={setDate}/></label><label>شهر<select value={cityId} onChange={e=>setCityId(e.target.value)}>{data.cities.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className="full-span">عنوان مأموریت<input value={title} onChange={e=>setTitle(e.target.value)}/></label><label>شروع<input type="time" value={start} onChange={e=>setStart(e.target.value)}/></label><label>پایان<input type="time" value={end} onChange={e=>setEnd(e.target.value)}/></label><label>وضعیت<select value={status} onChange={e=>setStatus(e.target.value as Mission['status'])}><option value="in_progress">در حال انجام</option><option value="planned">برنامه‌ریزی شده</option><option value="done">انجام شده</option><option value="cancelled">لغو شده</option></select></label><label className="full-span">توضیحات<textarea rows={3} value={notes} onChange={e=>setNotes(e.target.value)}/></label><div className="full-span"><strong>چاه‌های بازدیدشده</strong><div className="check-grid">{data.wells.filter(w=>w.cityId===cityId).map(w=><label className="check" key={w.id}><input type="checkbox" checked={selected.includes(w.id)} onChange={e=>setSelected(v=>e.target.checked?[...v,w.id]:v.filter(x=>x!==w.id))}/><span>{w.name}</span><small>{w.code}</small></label>)}</div></div></div><div className="modal-actions"><button className="primary" onClick={()=>onSave({id:initial?.id||id(),date,cityId,title,notes,startTime:start,endTime:end,status,wellIds:selected,travel:initial?.travel||[],otherExpenses:initial?.otherExpenses||[],files:initial?.files||[],meal:initial?.meal,createdAt:initial?.createdAt||new Date().toISOString()})}>{initial?'ذخیره تغییرات':'ساخت مأموریت'}</button></div></div>}

function Reports({data}:{data:AppData}) {
  const selectedWellsState=useState<string[]>([])
  const selectedWells=selectedWellsState[0],setSelectedWells=selectedWellsState[1]
  const exportingState=useState(false)
  const exporting=exportingState[0],setExporting=exportingState[1]
  const total=data.missions.reduce((s,m)=>s+(m.meal?.amount||0)+m.travel.reduce((a,t)=>a+t.amount,0)+m.otherExpenses.reduce((a,t)=>a+t.amount,0),0)
  const meal=data.missions.reduce((s,m)=>s+(m.meal?.amount||0),0)
  const travel=data.missions.reduce((s,m)=>s+m.travel.reduce((a,t)=>a+t.amount,0),0)
  const exportRows=(rows:string[][],name:string)=>{
    const csv='\uFEFF'+rows.map(r=>r.map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n')
    const u=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)
  }
  const exportWells=()=>exportRows([
    ['شهر','نام چاه','کد','وضعیت','Latitude','Longitude','آخرین تاریخ','کیفیت','قدرت','Path','Flow','خروجی','وضعیت خروجی','مقدار 4 mA','مقدار 20 mA','Transmitter','Sensor'],
    ...data.wells.map(w=>{const last=[...data.snapshots.filter(x=>x.wellId===w.id)].sort((a,b)=>b.date.localeCompare(a.date))[0];return [data.cities.find(c=>c.id===w.cityId)?.name||'',w.name,w.code,statusLabels[w.status],String(w.location?.latitude??''),String(w.location?.longitude??''),last?.date||'',String(last?.signalQuality??''),String(last?.signalPower??''),last?.soundPath||'',String(last?.flow??''),outputTypeLabels[last?.outputType||'unknown'],outputStatusLabels[last?.outputStatus||'no_panel'],String(last?.output4Value??''),String(last?.output20Value??''),last?.transmitterSerial||'',last?.sensorSerial||'']})
  ],'flowmeter-wells.csv')
  const exportMissions=()=>exportRows([
    ['تاریخ','عنوان','شهر','تعداد چاه','غذا','رفت و آمد','سایر','مجموع'],
    ...data.missions.map(m=>{const a=m.meal?.amount||0,b=m.travel.reduce((s,t)=>s+t.amount,0),c=m.otherExpenses.reduce((s,t)=>s+t.amount,0);return [m.date,m.title,data.cities.find(x=>x.id===m.cityId)?.name||'',String(m.wellIds.length),String(a),String(b),String(c),String(a+b+c)]})
  ],'flowmeter-missions.csv')
  const toggleAll=()=>setSelectedWells(selectedWells.length===data.wells.length?[]:data.wells.map(w=>w.id))
  const exportWellPhotos=async()=>{
    if(!selectedWells.length){alert('حداقل یک چاه را انتخاب کنید.');return}
    setExporting(true)
    try{
      const mod=await import('jszip'); const JSZip=mod.default
      const zip=new JSZip(); let count=0
      for(const wellId of selectedWells){
        const well=data.wells.find(w=>w.id===wellId); if(!well) continue
        const photos=data.snapshots.filter(s=>s.wellId===wellId).sort((a,b)=>a.date.localeCompare(b.date)).flatMap(s=>s.photos)
        if(!photos.length) continue
        const safe=(well.name||well.code||well.id).replace(/[\\/:*?"<>|]/g,'_')
        for(let i=0;i<photos.length;i++){
          const photo=photos[i]; const src=photo.url||photo.dataUrl; if(!src) continue
          let blob:Blob
          if(src.startsWith('data:')) blob=await (await fetch(src)).blob()
          else {const r=await fetch(src); if(!r.ok) throw new Error(`دریافت تصویر «${well.name}» ناموفق بود`); blob=await r.blob()}
          const ext=(blob.type.split('/')[1]||photo.name.split('.').pop()||'jpg').replace('jpeg','jpg')
          zip.file(`${safe}${photos.length>1?` - تصویر ${i+1}`:''}.${ext}`,blob); count++
        }
      }
      if(!count){alert('برای چاه‌های انتخاب‌شده هیچ عکس آپلودشده‌ای پیدا نشد.');return}
      const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}})
      const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=`تصاویر چاه‌ها-${todayISO()}.zip`;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)
    }catch(e){alert(`ساخت فایل ZIP ناموفق بود: ${e instanceof Error?e.message:String(e)}`)}finally{setExporting(false)}
  }
  return <>
    <div className="page-head"><div><span className="eyebrow">گزارش و جمع‌بندی</span><h1>گزارش‌ها</h1><p>نمای کلی نصب‌ها، چاه‌ها و هزینه‌های مأموریت‌ها</p></div><div className="head-actions"><button className="secondary" onClick={exportWells}>خروجی چاه‌ها CSV</button><button className="primary" onClick={exportMissions}>خروجی مأموریت‌ها CSV</button></div></div>
    <div className="stats-grid"><div className="stat"><span>کل هزینه</span><strong>{money(total)}</strong></div><div className="stat"><span>غذا</span><strong>{money(meal)}</strong></div><div className="stat"><span>رفت‌وآمد</span><strong>{money(travel)}</strong></div><div className="stat"><span>سایر</span><strong>{money(total-meal-travel)}</strong></div></div>
    <Section title="خروجی تصاویر چاه‌ها" subtitle="چاه‌های موردنظر را انتخاب کنید؛ همه عکس‌های ثبت‌شده هر چاه با نام همان چاه داخل یک فایل ZIP قرار می‌گیرند."><div className="report-export-head"><div><strong>{faDigits(selectedWells.length)}</strong> چاه انتخاب شده</div><div className="head-actions"><button className="secondary" type="button" onClick={toggleAll}>{selectedWells.length===data.wells.length?'لغو انتخاب همه':'انتخاب همه'}</button><button className="primary" type="button" disabled={exporting||!selectedWells.length} onClick={exportWellPhotos}>{exporting?<><RotateCcw size={16} className="spin"/> در حال ساخت ZIP…</>:<><Archive size={16}/> دریافت ZIP تصاویر</>}</button></div></div><div className="check-grid report-well-list">{data.wells.map(w=>{const n=data.snapshots.filter(s=>s.wellId===w.id).reduce((a,s)=>a+s.photos.length,0);return <label className="check" key={w.id}><input type="checkbox" checked={selectedWells.includes(w.id)} onChange={e=>setSelectedWells(v=>e.target.checked?[...v,w.id]:v.filter(x=>x!==w.id))}/><span><strong>{w.name}</strong><small>{data.cities.find(c=>c.id===w.cityId)?.name||''} • {faDigits(n)} عکس</small></span></label>})}</div>{!data.wells.length&&<Empty title="هنوز چاهی ثبت نشده"/>}</Section>
    <Section title="آخرین مأموریت‌ها"><div className="table-wrap"><table><thead><tr><th>تاریخ</th><th>عنوان</th><th>شهر</th><th>چاه‌ها</th><th>هزینه</th></tr></thead><tbody>{data.missions.map(m=><tr key={m.id}><td>{jalaliLabel(m.date)}</td><td>{m.title}</td><td>{data.cities.find(c=>c.id===m.cityId)?.name}</td><td>{m.wellIds.length}</td><td>{money((m.meal?.amount||0)+m.travel.reduce((a,t)=>a+t.amount,0)+m.otherExpenses.reduce((a,t)=>a+t.amount,0))}</td></tr>)}</tbody></table></div></Section>
  </>
}

function SettingsPage({data,persist}:{data:AppData;persist:(d:AppData)=>void}){
  const[saving,setSaving]=useState(false)
  const[message,setMessage]=useState('')
  const saveLocalToServer=async()=>{
    if(saving)return
    setSaving(true);setMessage('')
    try{
      const local=loadData()
      await syncCloudData(local)
      const fresh=await loadCloudData(local.theme)
      saveData(fresh)
      persist(fresh)
      setMessage(`✓ ذخیره و تأیید شد: ${faDigits(fresh.cities.length)} شهر، ${faDigits(fresh.wells.length)} چاه، ${faDigits(fresh.snapshots.length)} نصب/بازدید و ${faDigits(fresh.missions.length)} مأموریت در سرور ثبت است.`)
    }catch(e:any){
      setMessage(`✕ ذخیره‌سازی ناموفق بود: ${e?.message||'خطای نامشخص'}`)
    }finally{setSaving(false)}
  }
  return <><div className="page-head"><div><span className="eyebrow">تنظیمات</span><h1>تنظیمات</h1><p>نسخه عملیاتی برای استفاده میدانی.</p></div></div>
    <Section title="ذخیره‌سازی داده‌ها">
      <div className="notice">اطلاعات در Supabase ذخیره می‌شوند و فایل‌ها در Storage قرار می‌گیرند. Login و RLS مطابق طراحی فعلی استفاده نمی‌شوند.</div>
      <div className="settings-sync-card">
        <div><strong>ذخیره‌سازی و تأیید روی سرور</strong><p>داده‌های ذخیره‌شده روی این گوشی را به Supabase می‌فرستد، سپس دوباره از سرور می‌خواند و نتیجه را تأیید می‌کند.</p></div>
        <button className="primary" disabled={saving} onClick={saveLocalToServer}><CheckCircle2 size={17}/>{saving?'در حال ذخیره‌سازی…':'ذخیره‌سازی داده‌های محلی'}</button>
      </div>
      {message&&<div className={`sync-result ${message.startsWith('✓')?'success':'error'}`}>{message}</div>}
      <button className="danger-btn" onClick={()=>{localStorage.removeItem('flowmeter-app-v2');location.reload()}}><Trash2 size={17}/> پاک کردن داده‌های محلی این دستگاه</button>
    </Section></>
}

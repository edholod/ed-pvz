import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const server=createServer(async(req,res)=>{try{const name=decodeURIComponent(new URL(req.url,'http://local').pathname);const resolved=path.resolve(root,'.'+name+(name.endsWith('/')?'index.html':''));if(!resolved.startsWith(root))throw Error();const data=await readFile(resolved);res.setHeader('Content-Type',resolved.endsWith('.html')?'text/html':(resolved.endsWith('.js')||resolved.endsWith('.mjs'))?'text/javascript':resolved.endsWith('.css')?'text/css':'application/octet-stream');res.end(data)}catch{res.writeHead(404).end()}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CARDS_BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 const uid='11111111-1111-4111-8111-111111111111',staff='22222222-2222-4222-8222-222222222222';
 await context.addInitScript(({uid})=>{if(!sessionStorage.getItem('fixture-auth')){localStorage.setItem('edpvz-auth-v1',JSON.stringify({access_token:'synthetic-test-token',expires_at:9999999999,user:{id:uid}}));sessionStorage.setItem('fixture-auth','1')}},{uid});
 const tasks=[];
 let cloudState=null;
 let inviteActivated=false;
 let ownerComment='Проверено по записи';
 const backend=route=>{
  const p=new URL(route.request().url()).pathname;let data=[];
  if(p.endsWith('/edpvz_tasks')){
   if(route.request().method()==='POST'){
    const task=route.request().postDataJSON();
    assert.equal(task.assignee_id,staff);assert.equal(task.owner_id,uid);assert.equal(task.point_id,'5000');
    tasks.push({...task,status:'new',id:'test-task'});
   }
   data=tasks;
  }
  if(p.endsWith('/edpvz_points'))data=[{point_id:'5000',name:'Тестовый',owner_id:uid}];
  if(p.endsWith('/edpvz_memberships'))data=[{point_id:'5000',user_id:staff,status:'approved'}];
  if(p.endsWith('/edpvz_profiles'))data=route.request().url().includes('select=role')?[{role:'owner'}]:[{user_id:staff,username:'fixture_employee',role:'employee'}];
  if(p.endsWith('/edpvz_user_data'))data=cloudState?[{payload:cloudState}]:[];
  if(p.endsWith('/edpvz_dispute_redeem_password')){
   const body=route.request().postDataJSON();
   if(body){
    assert.equal(body.p_password,'Synthetic-test-password-2026');
    inviteActivated=true;data={organization_id:'org01'};
   }
  }
  if(p.endsWith('/edpvz_dispute_owner_access')){
   const body=route.request().postDataJSON();
   if(body?.p_action==='redeem'){
    assert.equal(body.p_code,'PVZ-0123456789ABCDEF0123456789ABCDEF');
    inviteActivated=true;data={organization_id:'org01'};
   }
   if(body?.p_action==='list')data=inviteActivated?[{id:'org01',name:'Тестовый собственник'}]:[];
   if(body?.p_action==='read'){
    assert.equal(body.p_org,'org01');
    data={points:[{id:'5000',name:'Тестовая точка'}],rows:[
     {id:'case01',point_id:'5000',title:'Тестовое удержание',amount:200,barcode:'000123',deadline:'2026-11-20',status:'Тикет в работе',wb_ticket_number:'7711',wb_ticket_status:'В работе',employee_fault:'Вина подтверждена',comment:ownerComment,photo_url:'https://basket-1.wbbasket.ru/test.webp'},
     {id:'case02',point_id:'5000',title:'Осеннее удержание',amount:400,deadline:'2026-10-15',status:'Вина сотрудника'}
    ]};
   }
  }
  if(p.endsWith('/edpvz_calendar_write')){const body=route.request().postDataJSON();if(body.p_revision!==(cloudState?.revision||0))data={conflict:true,...cloudState};else{cloudState={revision:body.p_revision+1,data:body.p_data};data=cloudState}}
  return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data),headers:{'access-control-allow-origin':'*'}});
 };
 await context.route('https://duerixyhzapotoeclggz.supabase.co/**',backend);
 await context.route(/https:\/\/(?!duerixyhzapotoeclggz\.supabase\.co)/,r=>r.abort());
 await context.route('https://raw.githubusercontent.com/edholod/ed-pvz/main/assets/wb-disputes/**',route=>
  route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="purple"/></svg>'}));
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/');await page.getByRole('link',{name:/Все инструменты управления/}).click();
 const frame=page.frameLocator('#viewer');
 await frame.getByRole('link',{name:'Локальные карточки сотрудников Локальные карточки и архив'}).click();
 await frame.getByRole('heading',{name:'Сотрудники',exact:true}).waitFor();
 assert.equal(await frame.locator('#tasks').isVisible(),false);
 assert.equal(await frame.locator('#management-home').isVisible(),false);
 await frame.getByLabel('ФИО').fill('Тестовый менеджер');
 await frame.locator('#employees').getByLabel('ПВЗ / адрес').fill('Тестовая точка');
 await frame.getByRole('button',{name:'Добавить сотрудника'}).click();
 await frame.getByRole('link',{name:'К моим ПВЗ'}).click();
 await frame.getByRole('link',{name:'Задачи и статусы Общие поручения сотрудников'}).click();
 await frame.getByRole('heading',{name:'Task Manager',exact:true}).waitFor();
 assert.equal(await frame.locator('#employees').isVisible(),false);
 assert.equal(await frame.locator('#requests').isVisible(),false);
 assert.match(decodeURIComponent(page.url()),/apps\/tasks/);
 await frame.locator('#who').selectOption(staff);
 await frame.locator('#title').fill('Проверить остатки');
 await frame.locator('#send').click();
 await frame.getByText('Проверить остатки',{exact:true}).waitFor();
 await page.reload();
 await frame.getByText('Проверить остатки',{exact:true}).waitFor();
 await page.goto(base+'/#section='+encodeURIComponent(base+'/apps/management/'));
 await frame.getByRole('link',{name:'Локальный журнал обращений Журнал обращений'}).click();
 await frame.getByRole('heading',{name:'Учёт обращений',exact:true}).waitFor();
 assert.equal(await frame.locator('#tasks').isVisible(),false);
 await page.getByRole('button',{name:'Управление',exact:true}).click();
 await frame.getByRole('heading',{name:'Управление ПВЗ',exact:true}).waitFor();
 await frame.getByRole('link',{name:'График смен Графики сотрудников'}).click();
 await frame.getByText('Команда аккаунта обновлена.',{exact:false}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Домой',exact:true}).count(),1);assert.equal(await frame.locator('#viewer').count(),0);
 assert.match(await page.locator('#external').getAttribute('href'),/\/apps\/control\/$/);
 assert.match(await frame.locator('#app').innerText(),/Тестовый/);
 await frame.locator('.day').nth(4).click();
 assert.match(await frame.locator('select[name="person"]').innerText(),/fixture_employee/);
 await frame.getByRole('button',{name:'Добавить смену',exact:true}).click();
 assert.match(await frame.locator('#sheet-root').innerText(),/fixture_employee/);
 await page.reload();await frame.getByText('Команда аккаунта обновлена.',{exact:false}).waitFor();
 const current=page.frames().find(f=>f.url().includes('/apps/control/'));
 assert.equal(await current.evaluate(()=>db.shifts.length),1);
 assert.equal(await current.evaluate(()=>db.people.length),1);
 // A second device starts empty and receives the full calendar.
 await current.evaluate(()=>synchronizeCalendar());
 assert.equal(cloudState.data.shifts.length,1);
 const other=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 await other.addInitScript(({uid})=>localStorage.setItem('edpvz-auth-v1',JSON.stringify({access_token:'synthetic-test-token',expires_at:9999999999,user:{id:uid}})),{uid});
 await other.route('https://duerixyhzapotoeclggz.supabase.co/**',backend);
 const second=await other.newPage();second.on('pageerror',e=>errors.push(e.message));await second.goto(base+'/apps/control/');
 await second.getByText('Команда аккаунта обновлена.',{exact:false}).waitFor();
 assert.equal(await second.evaluate(()=>db.shifts.length),1);assert.equal(await second.evaluate(()=>db.people.length),1);
 await second.evaluate(()=>commit(()=>db.people[0].rate=2500));await second.evaluate(()=>synchronizeCalendar());
 await current.evaluate(()=>synchronizeCalendar());assert.equal(await current.evaluate(()=>db.people[0].rate),2500);
 assert.equal(await current.evaluate(()=>db.shifts.length),1);
 await second.evaluate(()=>commit(()=>{
  db.points.push({id:'fixture-other-point',name:'Второй ПВЗ',market:'ozon'});
  db.people[0].points.push('fixture-other-point');
  db.people.push({id:'fixture-manager',name:'Управляющий',role:'manager',rate:0,color:'#A6C8E7',points:['fixture-other-point']});
  db.shifts.push({id:'fixture-manager-shift',point:'fixture-other-point',person:'fixture-manager',date:db.shifts[0].date,actual:false});
 }));
 await second.evaluate(()=>{setPoint('fixture-other-point');selectedDay=db.shifts[0].date;openSheet('day')});
 assert.equal(await second.locator('.day[title="Управляющий"]').count(),1);
 const shifts=second.locator('#sheet-root');
 await shifts.getByText('Управляющий',{exact:true}).waitFor();
 await shifts.getByText('Уже назначены в других ПВЗ',{exact:true}).waitFor();
 assert.equal(await shifts.getByRole('button',{name:'Добавить смену'}).count(),0);
 await shifts.getByRole('button',{name:/Тестовый/}).click();
 await shifts.getByText('fixture_employee',{exact:true}).waitFor();
 await other.close();
 // Old nested portal URLs are flattened into the same outer frame.
 await page.goto(base+'/#section='+encodeURIComponent(base+'/apps/management/'));
 await frame.getByRole('heading',{name:'Управление ПВЗ',exact:true}).waitFor();
 await page.locator('#viewer').evaluate((el,url)=>{el.src=url},base+'/#section='+encodeURIComponent(base+'/apps/control/'));
 await page.frameLocator('#viewer').getByText('Команда аккаунта обновлена.',{exact:false}).waitFor();
 assert.equal(await page.frameLocator('#viewer').locator('#viewer').count(),0);
 assert.equal(await page.getByRole('button',{name:'Домой',exact:true}).count(),1);
 await page.goto(base+'/');
 assert.equal(await page.locator('#owner-disputes').isVisible(),false);
 await page.getByRole('button',{name:'Ввести пароль к удержаниям',exact:true}).click();
 assert.equal(await page.locator('#search').getAttribute('type'),'password');
 await page.locator('#search').fill('Synthetic-test-password-2026');
 await page.locator('#search').press('Enter');
 await page.getByRole('link',{name:/Мои удержания Удержания по вашим ПВЗ/}).click();
 await frame.getByText('Тестовое удержание',{exact:true}).waitFor();
 const card=frame.locator('.case.working');
 await card.getByText('Вина подтверждена',{exact:true}).waitFor();
 await card.getByText('Проверено по записи',{exact:true}).waitFor();
 ownerComment='Комментарий сохранён после открытия';
 await frame.locator('body').evaluate(body=>body.ownerDocument.defaultView.dispatchEvent(new Event('focus')));
 await card.getByText('Комментарий сохранён после открытия',{exact:true}).waitFor();
 assert.equal(await frame.locator('.case.employee .owner-annotations').count(),0);

 await card.getByRole('img',{name:'Фото товара'}).waitFor();
 await card.locator('img').evaluate(img=>img.decode());
 assert.equal(await card.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(249, 237, 200)');
 assert.match(await frame.locator('.month-heading').first().innerText(),/ноябрь/i);
 assert.match(await frame.locator('.month-heading').nth(1).innerText(),/октябрь/i);
 await frame.getByLabel('Месяц срока обращения').selectOption('2026-10');
 assert.equal(await frame.locator('.case').count(),1);
 await frame.getByRole('button',{name:'Сбросить фильтры'}).click();
 await frame.getByLabel('Статус удержания').selectOption('Тикет в работе');
 assert.equal(await frame.locator('.case').count(),1);
 await frame.getByRole('button',{name:'Сбросить фильтры'}).click();
 await frame.getByLabel('Обращение в WB').selectOption('working');
 assert.equal(await frame.locator('.case').count(),1);
 await frame.getByRole('button',{name:'Сбросить фильтры'}).click();
 await frame.getByLabel('Поиск удержаний').fill('000123');
 assert.equal(await frame.locator('.case').count(),1);
 await frame.getByLabel('Поиск удержаний').fill('7711');
 assert.equal(await frame.locator('.case').count(),1);
 assert.equal(await frame.locator('.case-form').count(),0);

 await page.reload();
 await frame.getByText('Тестовое удержание',{exact:true}).waitFor();
 inviteActivated=false;
 await frame.getByRole('button',{name:'Обновить',exact:true}).click();
 await frame.getByText('Введи код доступа в поиске на главной странице.',{exact:true}).waitFor();
 assert.equal(await frame.getByText('Тестовое удержание',{exact:true}).count(),0);
 assert.deepEqual(errors,[]);console.log('PASS owner photos, colors, months, filters, search, read-only cards and password activation, scoped page, reload and revocation, separate management screens and task persistence, mobile navigation, nested portal recovery, cloud employee picker, shift save/reload, second-device calendar and salary synchronization');
 await context.close();
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}

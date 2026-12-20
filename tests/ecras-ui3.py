import random
from playwright.sync_api import sync_playwright
U='http://localhost:3939/'; R=str(random.randint(1000,9999)); errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); cx=b.new_context(viewport={'width':1400,'height':900}); pg=cx.new_page()
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(U+'#/registar'); pg.fill('#f_org','Assistência Minho'); pg.fill('#f_nome','Sofia Lima'); pg.fill('#f_email',f'n{R}@ex.pt'); pg.fill('#f_pass','segredo123'); pg.click('button.p'); pg.wait_for_selector('text=Quadro de serviços')
    pg.goto(U+'#/equipa'); pg.click('tr:has-text("Miguel Costa") button:has-text("Editar")'); pg.select_option('.dlg #f_hdias','5'); pg.fill('.dlg #f_pde','12:30'); pg.fill('.dlg #f_pate','13:30'); pg.screenshot(path='n1_horario.png'); pg.click('.dlg button.p'); pg.wait_for_selector('text=pausa 12:30')
    pg.click('text=+ Nova nota'); pg.wait_for_selector('#f_equip'); pg.select_option('#f_equip',label=pg.locator('#f_equip option', has_text='X5C-78421').inner_text()); pg.fill('#f_pedido','Manutenção preventiva'); pg.select_option('#f_tec',label='Miguel Costa'); pg.select_option('#f_ajud',label='Ana Silva'); pg.fill('#f_ini','2026-12-24T12:45')
    pg.click('button.p[type=submit]'); pg.wait_for_timeout(600); assert 'pausa' in pg.inner_text('#f_ini_e'), pg.inner_text('form'); assert pg.input_value('#f_pedido')=='Manutenção preventiva'
    pg.fill('#f_ini','2026-12-24T10:00'); pg.select_option('#f_rep','m'); pg.fill('#f_ate','2027-02-28'); pg.screenshot(path='n2_nova.png',full_page=True); pg.click('button.p[type=submit]'); pg.wait_for_selector('text=Série de manutenção planeada'); assert 'Série criada: 3 notas' in pg.inner_text('.bar'), pg.inner_text('body')[:300]
    pg.screenshot(path='n3_serie.png',full_page=True)
    pg.goto(U+'#/agenda'); pg.fill('input[type=date]','2026-12-24'); pg.dispatch_event('input[type=date]','change'); pg.wait_for_selector('text=segundo técnico'); pg.screenshot(path='n4_agenda.png')
    src=pg.locator('.card[draggable=true]').first; dst=pg.locator('h2:has-text("Luís Reis")'); src.drag_to(dst); pg.wait_for_timeout(1500); pg.screenshot(path='n5_arrastada.png')
    col=pg.locator('div:has(> h2:has-text("Luís Reis"))'); assert 'Clínica do Minho' in col.inner_text(), col.inner_text()
    pg.evaluate("localStorage.nxModo='t'"); pg.set_viewport_size({'width':390,'height':844}); pg.goto(U+'#/p'); pg.reload(); pg.wait_for_selector('text=Ler etiqueta com a câmara'); pg.click('text=Ler etiqueta com a câmara'); pg.wait_for_timeout(1200); pg.screenshot(path='n6_etiqueta.png'); assert 'manualmente' in pg.inner_text('.dlg'); pg.click('text=Escrever a série'); pg.fill('#f_serie','X5C-78421'); pg.click('button.p'); pg.wait_for_selector('text=Historial')
    b.close()
print('ERROS',errs or 'nenhum'); print('UI3 OK')

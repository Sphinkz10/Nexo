import sys, random
from playwright.sync_api import sync_playwright
U='http://localhost:3939/'; R=str(random.randint(1000,9999)); errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    cx=b.new_context(viewport={'width':1400,'height':900}); pg=cx.new_page()
    pg.on('pageerror',lambda e:errs.append('PAGEERR '+str(e))); pg.on('console',lambda m: errs.append('CONSOLE '+m.text) if m.type=='error' else None)
    pg.goto(U+'#/registar'); pg.fill('#f_org','Assistência Minho'); pg.fill('#f_nome','Sofia Lima'); pg.fill('#f_email',f'sofia{R}@ex.pt'); pg.fill('#f_pass','segredo123'); pg.click('button.p')
    pg.wait_for_selector('text=Quadro de serviços'); pg.screenshot(path='s1_quadro_vazio.png')
    # nova nota
    pg.click('text=+ Nova nota'); pg.wait_for_selector('#f_equip')
    pg.select_option('#f_equip',label=pg.locator('#f_equip option', has_text='X5C-78421').inner_text()); pg.fill('#f_pedido','O papel encrava na gaveta 2.'); pg.select_option('#f_cat','Alimentação de papel'); pg.fill('#f_comp','Gaveta 2')
    pg.select_option('#f_tec',label='Sofia Lima'); pg.fill('#f_ini','2026-12-21T09:30'); pg.dispatch_event('#f_comp','change'); pg.wait_for_timeout(300); pg.screenshot(path='s2_nova.png')
    pg.click('button.p[type=submit]'); pg.wait_for_selector('text=NS 1048'); pg.screenshot(path='s3_nota.png')
    pg.goto(U+'#/quadro'); pg.wait_for_selector('text=Clínica do Minho'); pg.click('.card.clk'); pg.wait_for_timeout(300); pg.screenshot(path='s4_quadro.png')
    for r in ['agenda','lista','clientes','equipa','equips','avisos','org','diverg','analise']:
        pg.goto(U+'#/'+r); pg.wait_for_timeout(400)
    pg.goto(U+'#/agenda'); pg.fill('input[type=date]','2026-12-21'); pg.dispatch_event('input[type=date]','change'); pg.wait_for_timeout(300); pg.screenshot(path='s5_agenda.png')
    # técnico, mobile
    pg.evaluate("localStorage.nxModo='t'"); pg.set_viewport_size({'width':390,'height':844}); pg.goto(U+'#/'); pg.reload(); pg.wait_for_selector('text=O meu dia'); pg.screenshot(path='t1_dia.png')
    pg.click('text=Clínica do Minho'); pg.wait_for_selector('text=Possível avaria repetida'); pg.screenshot(path='t2_nota.png',full_page=True)
    pg.click('text=Registar visita'); pg.wait_for_selector('#r_feito'); pg.fill('#r_feito','Retirei o papel encravado e verifiquei os rolos.'); pg.click('button:has-text("Em progresso")')
    pg.wait_for_selector('#r_falta'); pg.click('button.p'); pg.wait_for_timeout(200); pg.screenshot(path='t3_validacao.png',full_page=True)
    assert pg.input_value('#r_feito').startswith('Retirei'), 'texto perdido'
    pg.click('button:has-text("material")'); pg.fill('#r_falta','Substituir dois rolos de alimentação.'); pg.fill('#r_rdata','2026-12-23'); pg.fill('#r_rhora','10:00'); pg.fill('#r_ini','2026-12-21T09:30')
    cx.set_offline(True); pg.wait_for_timeout(300); pg.screenshot(path='t4_progresso.png',full_page=True)
    pg.click('button.p'); pg.wait_for_selector('text=Fila de envio'); pg.wait_for_timeout(500); pg.screenshot(path='t5_fila_offline.png')
    assert 'Por enviar' in pg.inner_text('main'), 'fila sem por enviar'
    pg.reload(); pg.wait_for_selector('text=Fila de envio'); assert 'Por enviar' in pg.inner_text('main'), 'fila nao sobrevive a reinicio (T10)'
    cx.set_offline(False); pg.click('text=Tentar agora'); pg.wait_for_selector('text=Recebido pelo servidor'); pg.screenshot(path='t6_fila_online.png')
    # controlo confirma regresso
    pg.evaluate("localStorage.nxModo='c'"); pg.set_viewport_size({'width':1400,'height':900}); pg.goto(U+'#/quadro'); pg.reload(); pg.wait_for_selector('text=Em progresso (1)'); pg.click('text=Clínica do Minho'); pg.wait_for_selector('text=Confirmar regresso'); pg.screenshot(path='s6_regresso.png')
    pg.click('button:has-text("Confirmar regresso")'); pg.wait_for_selector('.dlg'); pg.screenshot(path='s7_dlg.png'); pg.click('.dlg button.p'); pg.wait_for_selector('text=Confirmada')
    # técnico conclui visita 2 com assinatura
    pg.evaluate("localStorage.nxModo='t'"); pg.set_viewport_size({'width':390,'height':844}); pg.goto(U+'#/'); pg.reload(); pg.wait_for_selector('text=O meu dia'); pg.wait_for_timeout(1500); pg.click('.card.clk'); pg.click('text=Iniciar visita 2')
    pg.fill('#r_ini','2026-12-23T10:00'); pg.fill('#r_feito','Substituí os rolos da gaveta 2.'); pg.fill('#r_min','45'); pg.fill('#r_mat','2 × rolo de alimentação'); pg.click('button:has-text("Concluir")'); pg.wait_for_selector('#r_resultado')
    pg.select_option('#r_resultado','Reparada'); pg.fill('#r_teste','20 folhas impressas sem falhas.')
    pg.locator('canvas.as').scroll_into_view_if_needed(); bx=pg.locator('canvas.as').bounding_box(); pg.mouse.move(bx['x']+20,bx['y']+60); pg.mouse.down(); pg.mouse.move(bx['x']+150,bx['y']+90); pg.mouse.move(bx['x']+250,bx['y']+40); pg.mouse.up()
    pg.screenshot(path='t7_concluir.png',full_page=True); pg.click('text=Rever fecho'); pg.wait_for_selector('text=Concluir a NS 1048?'); pg.screenshot(path='t8_confirmar.png'); pg.click('text=Confirmar fecho')
    pg.wait_for_selector('text=Recebido pelo servidor'); pg.wait_for_timeout(800); pg.screenshot(path='t9_fila.png',full_page=True)
    pg.goto(U+'#/p'); pg.fill('#f_serie','0br-55120'); pg.click('button.p'); pg.wait_for_selector('text=MFC-L8690'); pg.goto(U+'#/ag'); pg.wait_for_timeout(300); pg.screenshot(path='t10_agenda.png'); pg.goto(U+'#/av'); pg.wait_for_timeout(200)
    # controlo: rever e faturar
    pg.evaluate("localStorage.nxModo='c'"); pg.set_viewport_size({'width':1400,'height':900}); pg.goto(U+'#/lista'); pg.reload(); pg.wait_for_selector('span.chip:has-text("Por faturar")'); pg.click('tr.clk'); pg.wait_for_selector('text=Tempo técnico: 1 h 05 min'); pg.screenshot(path='s8_rever.png',full_page=True)
    pg.click('button:has-text("Ver assinatura")'); pg.wait_for_selector('.dlg img'); pg.click('.bg')
    pg.click('button:has-text("Fecho financeiro")'); pg.click('.dlg button.p'); pg.wait_for_timeout(400); assert 'referência' in pg.inner_text('.dlg'), 'T17 UI'
    pg.fill('.dlg #f_ref','FT 2026/812'); pg.fill('.dlg #f_data','2026-12-23'); pg.click('.dlg button.p'); pg.wait_for_selector('text=Decisão financeira: Faturada'); pg.screenshot(path='s9_faturada.png',full_page=True)
    pg.goto(U+'#/avisos'); pg.wait_for_timeout(300); pg.screenshot(path='s10_avisos.png'); pg.goto(U+'#/analise'); pg.wait_for_timeout(300); pg.screenshot(path='s11_analise.png')
    b.close()
print('ERROS:',errs or 'nenhum'); print('UI OK')

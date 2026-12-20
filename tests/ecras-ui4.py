import random
from playwright.sync_api import sync_playwright
U='http://localhost:3939/'; R=str(random.randint(1000,9999)); errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); cx=b.new_context(viewport={'width':1400,'height':900}); pg=cx.new_page()
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(U+'#/registar'); pg.fill('#f_org','Assistência Minho'); pg.fill('#f_nome','Sofia Lima'); pg.fill('#f_email',f'd{R}@ex.pt'); pg.fill('#f_pass','segredo123'); pg.click('button.p'); pg.wait_for_selector('text=Quadro de serviços')
    pg.click('text=+ Nova nota'); pg.wait_for_selector('#f_equip'); pg.select_option('#f_equip',label=pg.locator('#f_equip option', has_text='X5C-78421').inner_text()); pg.fill('#f_pedido','O papel encrava na gaveta 2.'); pg.select_option('#f_prio','urgente'); pg.fill('#f_prazo','2026-12-21'); pg.select_option('#f_tec',label='Sofia Lima'); pg.fill('#f_ini','2026-12-21T09:30'); pg.click('button.p[type=submit]'); pg.wait_for_selector('text=! Urgente')
    pg.goto(U+'#/quadro'); pg.wait_for_selector('.card:has-text("Urgente")'); pg.screenshot(path='d1_quadro.png')
    pg.evaluate("localStorage.nxModo='t'"); pg.set_viewport_size({'width':390,'height':844}); pg.goto(U+'#/'); pg.reload(); pg.wait_for_selector('text=O meu dia'); pg.wait_for_timeout(1200); pg.click('.card.clk'); pg.click('text=Registar visita'); pg.fill('#r_feito','Substituí os rolos.'); pg.click('button:has-text("Concluir")'); pg.select_option('#r_resultado','Reparada')
    pg.locator('canvas.as').scroll_into_view_if_needed(); bx=pg.locator('canvas.as').bounding_box(); pg.mouse.move(bx['x']+20,bx['y']+60); pg.mouse.down(); pg.mouse.move(bx['x']+150,bx['y']+90); pg.mouse.move(bx['x']+250,bx['y']+40); pg.mouse.up()
    pg.click('text=Rever fecho'); pg.click('text=Confirmar fecho'); pg.wait_for_selector('text=Recebido pelo servidor'); pg.wait_for_timeout(1000)
    pg.evaluate("localStorage.nxModo='c'"); pg.set_viewport_size({'width':1400,'height':900}); pg.goto(U+'#/lista'); pg.reload(); pg.wait_for_selector('tr.clk'); pg.click('tr.clk'); pg.click('button:has-text("Relatório para o cliente")'); pg.wait_for_selector('text=Tempo total de mão de obra')
    pg.check('label:has-text("Assinatura do cliente") input'); pg.wait_for_selector('img[alt="Assinatura do cliente"]'); pg.screenshot(path='d2_doc.png',full_page=True)
    pg.emulate_media(media='print'); assert not pg.is_visible('.top') and not pg.is_visible('.np'); pg.pdf(path='d3_relatorio.pdf') if False else None; pg.screenshot(path='d3_print.png',full_page=True); pg.emulate_media(media='screen')
    pg.click('button:has-text("Registar envio por email")'); pg.fill('.dlg #f_para','cliente@exemplo.pt'); pg.evaluate("window.__nav=0"); pg.click('.dlg button.p'); pg.wait_for_selector('text=enviada para cliente@exemplo.pt')
    b.close()
print('ERROS',errs or 'nenhum'); print('UI4 OK')

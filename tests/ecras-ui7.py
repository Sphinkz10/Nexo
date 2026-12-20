import random
from playwright.sync_api import sync_playwright
U='http://localhost:3939/'; R=str(random.randint(1000,9999)); errs=[]
PNG='/tmp/eq.png'
from PIL import Image; Image.new('RGB',(800,500),(200,210,220)).save(PNG); open('/tmp/manual.txt','w').write('Manual de teste')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); cx=b.new_context(viewport={'width':1400,'height':900}); pg=cx.new_page()
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(U+'#/registar'); pg.fill('#f_org','Assistência Minho'); pg.fill('#f_nome','Sofia Lima'); pg.fill('#f_email',f'e{R}@ex.pt'); pg.fill('#f_pass','segredo123'); pg.click('button.p'); pg.wait_for_selector('text=Quadro de serviços')
    pg.goto(U+'#/equips'); pg.click('tr:has-text("X5C-78421")'); pg.wait_for_selector('text=Historial por série')
    pg.set_input_files('input[aria-label="Fotografia do equipamento"]',PNG); pg.wait_for_selector('img[alt^="Fotografia de"]'); pg.wait_for_function("document.querySelector('img[alt^=\"Fotografia de\"]').naturalWidth>0")
    pg.set_input_files('input[aria-label="Documento do equipamento"]','/tmp/manual.txt'); pg.wait_for_selector('.dlg'); pg.click('.dlg button.p'); pg.wait_for_selector('a:has-text("manual.txt")')
    pg.click('button:has-text("Editar ou transferir")'); pg.fill('.dlg #f_contrato','Manutenção anual'); pg.fill('.dlg #f_contratoAte','2026-12-31'); pg.click('.dlg button.p'); pg.wait_for_selector('text=A rever'); pg.screenshot(path='/tmp/e1_equip.png',full_page=True)
    pg.goto(U+'#/analise'); pg.wait_for_selector('text=Contratos a rever'); pg.goto(U+'#/equipa'); pg.wait_for_selector('text=último acesso')
    pg.click('text=+ Nova nota'); pg.wait_for_selector('#f_equip'); pg.select_option('#f_equip',label=pg.locator('#f_equip option', has_text='X5C-78421').inner_text()); pg.fill('#f_pedido','Teste'); pg.select_option('#f_tec',label='Sofia Lima'); pg.fill('#f_ini','2026-12-21T09:30'); pg.click('button.p[type=submit]'); pg.wait_for_selector('text=Marcações')
    pg.evaluate("localStorage.nxModo='t'"); pg.set_viewport_size({'width':390,'height':844}); pg.goto(U+'#/'); pg.reload(); pg.wait_for_selector('text=O meu dia'); pg.wait_for_timeout(1200); pg.click('.card.clk'); pg.wait_for_selector('img[alt^="Fotografia de"]'); pg.wait_for_selector('a:has-text("manual.txt")'); pg.screenshot(path='/tmp/e2_nota.png',full_page=True)
    pg.click('text=Registar visita'); pg.wait_for_selector('#r_preto'); pg.fill('#r_preto','43000'); pg.fill('#r_feito','Leitura.'); pg.click('button:has-text("Concluir")'); pg.select_option('#r_resultado','Reparada'); pg.click('text=Rever fecho'); pg.click('text=Confirmar fecho'); pg.wait_for_selector('text=Recebido pelo servidor')
    b.close()
print('ERROS',errs or 'nenhum'); print('UI7 OK')

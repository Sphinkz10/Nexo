import random
from playwright.sync_api import sync_playwright
U='http://localhost:3939/'; R=str(random.randint(1000,9999)); errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); cx=b.new_context(viewport={'width':1400,'height':900}); pg=cx.new_page()
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(U+'#/registar'); pg.fill('#f_org','Assistência Minho'); pg.fill('#f_nome','Sofia Lima'); pg.fill('#f_email',f'k{R}@ex.pt'); pg.fill('#f_pass','segredo123'); pg.click('button.p'); pg.wait_for_selector('text=Quadro de serviços')
    pg.goto(U+'#/stock'); pg.click('text=+ Artigo'); pg.fill('.dlg #f_nome','Rolo de alimentação'); pg.click('.dlg button.p'); pg.wait_for_selector('td:has-text("Rolo de alimentação")')
    pg.click('button:has-text("Entrada no armazém")'); pg.fill('.dlg #f_q','10'); pg.click('.dlg button.p'); pg.wait_for_selector('text=Entrada no armazém · 10')
    pg.click('button:has-text("Entregar a viatura")'); pg.fill('.dlg #f_q','4'); pg.select_option('.dlg #f_tec',label='Sofia Lima'); pg.click('.dlg button.p'); pg.wait_for_selector('text=Entrega à viatura · 4'); pg.screenshot(path='k1_stock.png')
    def nota(ini,loc):
        pg.click('text=+ Nova nota'); pg.wait_for_selector('#f_equip'); pg.select_option('#f_equip',label=pg.locator('#f_equip option', has_text=loc).inner_text()); pg.fill('#f_pedido','Teste'); pg.select_option('#f_cat','Alimentação de papel'); pg.fill('#f_comp','Gaveta 2'); pg.select_option('#f_tec',label='Sofia Lima'); pg.fill('#f_ini',ini); pg.fill('#f_dur','30'); pg.click('button.p[type=submit]'); pg.wait_for_selector('text=Marcações')
    nota('2026-12-21T09:30','X5C-78421'); nota('2026-12-21T10:05','0BR-55120')
    pg.goto(U+'#/agenda'); pg.fill('input[type=date]','2026-12-21'); pg.dispatch_event('input[type=date]','change'); pg.wait_for_selector('text=Risco de atraso'); pg.screenshot(path='k2_agenda.png'); assert '2 visita(s)' in pg.inner_text('main') and 'Monção, Valença' in pg.inner_text('main')
    pg.evaluate("localStorage.nxModo='t'"); pg.set_viewport_size({'width':390,'height':844}); pg.goto(U+'#/'); pg.reload(); pg.wait_for_selector('text=O meu dia'); pg.wait_for_timeout(1200); pg.click('.card.clk:has-text("Clínica do Minho")'); pg.click('text=Registar visita'); pg.wait_for_selector('text=Peças da viatura')
    pg.fill('input[aria-label=Quantidade]','2'); pg.click('button:has-text("Juntar")'); pg.wait_for_selector('text=2 × Rolo de alimentação'); pg.fill('#r_feito','Substituí os rolos.'); pg.click('button:has-text("Concluir")'); pg.select_option('#r_resultado','Reparada'); pg.screenshot(path='k3_pecas.png',full_page=True)
    pg.click('text=Rever fecho'); assert 'Peças da viatura: 2 × Rolo de alimentação' in pg.inner_text('.dlg'); pg.click('text=Confirmar fecho'); pg.wait_for_selector('text=Recebido pelo servidor'); pg.wait_for_timeout(800)
    pg.evaluate("localStorage.nxModo='c'"); pg.set_viewport_size({'width':1400,'height':900}); pg.goto(U+'#/stock'); pg.reload(); pg.wait_for_selector('text=Aplicação em visita · 2'); 
    pg.goto(U+'#/lista'); pg.click('tr.clk:has-text("Clínica do Minho")'); pg.click('text=Validar como solução'); pg.click('.dlg button.p'); pg.wait_for_selector('text=Solução verificada pela equipa')
    pg.goto(U+'#/analise'); pg.wait_for_selector('text=C505 · Alimentação de papel · Gaveta 2'); pg.screenshot(path='k4_analise.png',full_page=True)
    b.close()
print('ERROS',errs or 'nenhum'); print('UI5 OK')

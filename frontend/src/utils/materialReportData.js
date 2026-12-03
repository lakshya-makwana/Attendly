import {formatDateIndian} from './dateUtils.js';

// Explicit text cells prevent Excel formula interpretation, including leading whitespace/control text.
export const safeExcelText = value => {
  const text=String(value);
  const leading=text.split('').find(c=>! /\s/.test(c)&&c.charCodeAt(0)>31);
  return leading && '=+-@'.includes(leading) ? "'"+text : text;
};
export const ledgerMaterials = (data,event) => event.kind.startsWith('Purchase') ? (data.purchases.find(p=>p.id===event.id)?.items||[]).map(i=>`${i.category_name} · ${Number(i.quantity)} ${i.unit}`).join('; ') : '';
export const materialReportSections = data => {
  const summary=[['Period',`${formatDateIndian(data.start)} – ${formatDateIndian(data.end)}`],
    ['Opening outstanding as of start',Number(data.opening_outstanding)],
    ['Opening balances added in period (net corrections)',Number(data.opening_balance_activity||0)],
    ['Material expenses incurred (net corrections)',Number(data.material_expenses)],
    ['Payments in period (net reversals)',Number(data.payments_made)],
    ['Paid against period purchases (current)',Number(data.paid)],
    ['Closing outstanding as of period end',Number(data.closing_outstanding)],
    ['Current outstanding (all history)',Number(data.current_outstanding)]];
  if(data.vendor) summary.unshift(['Vendor',data.vendor.name],['Phone',data.vendor.phone],['Address',data.vendor.address],['GSTIN',data.vendor.gstin]);
  if(data.site) summary.unshift(['Site',data.site.name]);
  if(data.labour_expenses!==undefined)summary.push(['Labour expenses',Number(data.labour_expenses)],['Combined labour + material expenses',Number(data.combined_expenses)]);
  const sections=[{title:'Summary (INR)',columns:['Description','Value'],rows:summary},
    {title:'Dated ledger · corrections retained (INR)',columns:['Date','Entry','Record','Materials / quantity','Vendor','Site','Debit','Credit','Outstanding at day end','Notes / reason'],rows:data.events.map(e=>[
      formatDateIndian(e.date),e.kind,e.id,ledgerMaterials(data,e),e.vendor,e.site,Number(e.debit),Number(e.credit),Number(e.balance),[e.notes,e.reason].filter(Boolean).join(' · ')])},
    {title:'Material purchases · invoice amounts only on first item row (INR)',columns:['Date','Invoice','Site','Vendor','Category','Quantity','Unit','Rate','Original item cost','Transport','Other','Discount','Original total','Paid (current)','Pending (current)','Cancellation','Net expense in period'],
      rows:data.purchases.flatMap(p=>p.items.map((i,n)=>[formatDateIndian(p.date),p.invoice,p.site,p.vendor,i.category_name,Number(i.quantity),i.unit,Number(i.rate),Number(i.cost),
        ...(n===0?[Number(p.transport),Number(p.other),Number(p.discount),Number(p.total),Number(p.paid),Number(p.pending),p.cancelled_on?`${formatDateIndian(p.cancelled_on)}: ${p.correction_reason}`:'',Number(p.expense_in_period??p.total)]:['','','','','','','',''])]))},
    {title:'Payment transactions (full payment; allocations below identify site portions)',columns:['Date','Payment','Total (INR)','Method','Reference','Notes','Reversed on','Reason'],
      rows:data.payments.map(p=>[formatDateIndian(p.date),p.id,Number(p.total),p.method,p.reference,p.notes,p.reversed_on?formatDateIndian(p.reversed_on):'',p.correction_reason||''])},
    {title:'Payment allocations (INR)',columns:['Payment','Site ID','Obligation','Amount'],rows:data.allocations.map(a=>{
      const items=a.purchase_id?ledgerMaterials(data,{kind:'Purchase',id:a.purchase_id}):'';
      return [a.payment_id,a.site_id,a.purchase_id?(items?`Purchase #${a.purchase_id}: ${items}`:`Purchase #${a.purchase_id}`):`Opening balance #${a.opening_id}`,Number(a.amount)];
    })}];
  if(data.site_breakdowns){
    sections.push({title:'Material-category item-cost breakdown · excludes charges / discounts (INR)',columns:['Site ID','Category','Item costs'],rows:Object.entries(data.site_breakdowns).flatMap(([id,s])=>s.material_categories.map(c=>[Number(id),c.name,Number(c.amount)]))});
    sections.push({title:'Vendor expense breakdown · includes invoice charges / discounts (INR)',columns:['Site ID','Vendor','Expense'],rows:Object.entries(data.site_breakdowns).flatMap(([id,s])=>s.material_vendors.map(v=>[Number(id),v.name,Number(v.amount)]))});
  }
  return sections;
};

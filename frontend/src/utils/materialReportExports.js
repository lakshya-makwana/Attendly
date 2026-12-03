import {materialReportSections,safeExcelText} from './materialReportData.js';

export const exportMaterialExcel=async(data,title)=>{
  const [XLSX,{deliverExcel}]=await Promise.all([import('xlsx'),import('./excelExport.js')]);
  const wb=XLSX.utils.book_new();
  materialReportSections(data).forEach((s,index)=>{
    const rows=[[s.title],s.columns,...s.rows].map(r=>r.map(v=>typeof v==='number'?v:safeExcelText(v??'')));
    const sheet=XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols']=s.columns.map(()=>({wch:23}));
    // Defensive invariant: user data must never become formula cells.
    Object.entries(sheet).forEach(([key,cell])=>{if(!key.startsWith('!')&&cell.f)delete cell.f;});
    XLSX.utils.book_append_sheet(wb,sheet,`Report ${index+1}`);
  });
  return deliverExcel({workbook:wb,filename:`Materials_${data.start}_${data.end}.xlsx`,title});
};

export const exportMaterialPdf=async(data,title)=>{
  const [{jsPDF},{autoTable},{deliverPdf}]=await Promise.all([import('jspdf'),import('jspdf-autotable'),import('./pdfExport.js')]);
  const doc=new jsPDF({orientation:'landscape',format:'a4'});
  doc.setFontSize(16);doc.text(title,12,15);doc.setFontSize(10);doc.text(`${data.start} to ${data.end} | All amounts INR`,12,22);
  let y=30;
  materialReportSections(data).forEach(section=>{
    if(y>175){doc.addPage();y=15;}
    doc.setFontSize(11);doc.text(section.title,12,y);
    autoTable(doc,{startY:y+4,head:[section.columns],body:section.rows.map(r=>r.map(v=>typeof v==='number'?v.toLocaleString('en-IN',{maximumFractionDigits:4}):String(v??''))),
      styles:{fontSize:7,cellPadding:2,overflow:'linebreak'},headStyles:{fillColor:[30,30,30]},margin:{left:12,right:12},theme:'grid'});
    y=doc.lastAutoTable.finalY+12;
  });
  return deliverPdf({doc,filename:`Materials_${data.start}_${data.end}.pdf`,title});
};

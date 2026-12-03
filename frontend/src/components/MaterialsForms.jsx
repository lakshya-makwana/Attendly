import React, {useState} from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import Close from '@mui/icons-material/Close';
import ArrowBackIosNew from '@mui/icons-material/ArrowBackIosNew';
import {useMaterialWrite} from '../utils/useMaterialWrite';
import api from '../api/client';
import {errorMessage, indianBusinessDate, inr, materialColors, materialFormSx, methods, purchasePreview, units} from '../utils/materials';

export const Field = ({label, value, onChange, required, slotProps = {}, ...props}) => (
  <Box sx={{minWidth: 0, width: '100%'}}>
    {label ? (
      <Typography component="label" sx={{display: 'block', fontSize: 12, fontWeight: 600, color: '#52525b', mb: 0.75}}>
        {label}{required ? ' *' : ''}
        <TextField
          fullWidth
          required={required}
          value={value ?? ''}
          onChange={e => onChange(e.target.value)}
          sx={{mt: 0.6}}
          slotProps={{...slotProps, htmlInput: {...slotProps.htmlInput, 'aria-label': label}}}
          {...props}
        />
      </Typography>
    ) : (
      <TextField
        fullWidth
        required={required}
        value={value ?? ''}
        onChange={e => onChange(e.target.value)}
        slotProps={slotProps}
        {...props}
      />
    )}
  </Box>
);

export const Choice = ({label, value, onChange, rows, all, onLoadMore, slotProps = {}, ...props}) => (
  <>
    <Field
      select
      label={label}
      value={value}
      onChange={onChange}
      slotProps={{...slotProps, ...(all ? {select: {displayEmpty: true, ...slotProps.select}} : {})}}
      {...props}
    >
      {all && <MenuItem value="">{all}</MenuItem>}
      {rows.map(r => <MenuItem key={r.id ?? r} value={r.id ?? r}>{r.name ?? r}</MenuItem>)}
    </Field>
    {onLoadMore && (
      <Button variant="outlined" size="small" sx={{alignSelf: 'flex-start'}} onClick={onLoadMore}>
        Load more {label.toLowerCase()} options
      </Button>
    )}
  </>
);

export const Amount = props => <Field {...props} slotProps={{htmlInput: {inputMode: 'decimal', maxLength: 18}}} />;

export function FormDialog({title, children, onClose, onSubmit, busy, error, submit = 'Save'}) {
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={busy ? undefined : onClose}
      sx={{...materialFormSx, '& .MuiDialog-container': {alignItems: {xs: 'flex-end', sm: 'center'}}, '& .MuiBackdrop-root': {backdropFilter: 'blur(3px)'}}}
      slotProps={{
        paper: {
          sx: {
            m: {xs: 0, sm: 2},
            width: {xs: '100%', sm: 'calc(100% - 32px)'},
            maxHeight: 'calc(100dvh - max(24px, env(safe-area-inset-top)))',
            borderRadius: {xs: '20px 20px 0 0', sm: '16px'},
            bgcolor: '#faf9f6',
            overflow: 'hidden',
          },
        },
      }}
    >
      <Box component="form" onSubmit={e => {e.preventDefault(); onSubmit();}} sx={{display: 'flex', flexDirection: 'column', maxHeight: 'inherit'}}>
        <DialogTitle
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            p: 1.5,
            bgcolor: '#ffffff',
            borderBottom: `1px solid ${materialColors.line}`,
            fontSize: 17,
            fontWeight: 700,
          }}
        >
          <IconButton aria-label="Go back" disabled={busy} onClick={onClose}>
            <ArrowBackIosNew sx={{fontSize: 17}} />
          </IconButton>
          <Box sx={{flex: 1, textAlign: 'center', px: 1}}>{title}</Box>
          <IconButton aria-label="Close" disabled={busy} onClick={onClose}>
            <Close sx={{fontSize: 20}} />
          </IconButton>
        </DialogTitle>
        <DialogContent sx={{overflowY: 'auto', overscrollBehavior: 'contain', p: 2.5}}>
          <Stack spacing={2} sx={{pt: 0.5}}>
            {error && <Alert severity="error" role="alert">{error}</Alert>}
            {children}
          </Stack>
        </DialogContent>
        <DialogActions
          sx={{
            p: 2.5,
            pt: 1.75,
            pb: 'max(20px, env(safe-area-inset-bottom))',
            bgcolor: '#ffffff',
            borderTop: `1px solid ${materialColors.line}`,
          }}
        >
          <Button fullWidth type="submit" variant="contained" disabled={busy}>
            {busy ? 'Saving…' : submit}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function VendorForm({vendor, onClose, onSaved, sites = []}) {
  const [form, setForm] = useState(
    vendor
      ? Object.fromEntries(['name', 'phone', 'address', 'gstin', 'notes', 'is_active'].map(k => [k, vendor[k]]))
      : {name: '', phone: '', address: '', gstin: '', notes: '', is_active: true},
  );
  const {run, busy, error, setError} = useMaterialWrite();
  const [openings, setOpenings] = useState([]);
  const [confirmed, setConfirmed] = useState(false);
  const [siteRows, setSiteRows] = useState(sites);
  const field = k => ({value: form[k], onChange: v => setForm(f => ({...f, [k]: v}))});

  return (
    <FormDialog
      title={vendor ? 'Edit vendor' : 'Add vendor'}
      onClose={onClose}
      busy={busy}
      error={error}
      onSubmit={() => {
        if (openings.length && !confirmed) {
          setError('Confirm the existing dues before saving.');
          return;
        }
        run(
          vendor ? `/vendors/${vendor.id}` : '/vendors',
          vendor ? form : {...form, opening_balances: openings.map(o => ({...o, site_id: Number(o.site_id), confirmed}))},
          onSaved,
          vendor ? 'put' : 'post',
          openings.length > 0,
        );
      }}
    >
      <Field label="Vendor or business name" required {...field('name')} slotProps={{htmlInput: {maxLength: 150}}} />
      <Field label="Phone" type="tel" {...field('phone')} slotProps={{htmlInput: {maxLength: 30}}} />
      <Field label="Address" {...field('address')} multiline slotProps={{htmlInput: {maxLength: 500}}} />
      <Field label="GSTIN" {...field('gstin')} slotProps={{htmlInput: {maxLength: 15}}} />
      <Field label="Notes" {...field('notes')} multiline slotProps={{htmlInput: {maxLength: 2000}}} />
      <FormControlLabel
        control={<Checkbox checked={form.is_active} onChange={e => setForm({...form, is_active: e.target.checked})} />}
        label="Active vendor"
      />
      {!vendor && (
        <>
          <Typography variant="body2" sx={{color: materialColors.muted, fontWeight: 600}}>Existing dues (optional)</Typography>
          {openings.map((o, index) => (
            <Stack key={index} spacing={1.5} sx={{border: `1px solid ${materialColors.line}`, borderRadius: '14px', p: 2, bgcolor: '#ffffff'}}>
              <Typography fontWeight={700}>Existing dues {index + 1}</Typography>
              <Choice
                label={`Opening site ${index + 1}`}
                required
                rows={siteRows}
                value={o.site_id}
                onChange={v => setOpenings(rows => rows.map((r, n) => (n === index ? {...r, site_id: v} : r)))}
              />
              <Field
                label={`Opening effective date ${index + 1}`}
                type="date"
                required
                value={o.date}
                onChange={v => setOpenings(rows => rows.map((r, n) => (n === index ? {...r, date: v} : r)))}
                slotProps={{inputLabel: {shrink: true}, htmlInput: {max: indianBusinessDate()}}}
              />
              <Amount
                label={`Existing dues ${index + 1} (₹)`}
                required
                value={o.total}
                onChange={v => setOpenings(rows => rows.map((r, n) => (n === index ? {...r, total: v} : r)))}
              />
              <Field
                label={`Opening notes ${index + 1}`}
                value={o.notes}
                onChange={v => setOpenings(rows => rows.map((r, n) => (n === index ? {...r, notes: v} : r)))}
                slotProps={{htmlInput: {maxLength: 2000}}}
              />
              <Button color="error" variant="outlined" size="small" onClick={() => setOpenings(rows => rows.filter((_, n) => n !== index))}>
                Remove existing dues {index + 1}
              </Button>
            </Stack>
          ))}
          <Button
            variant="outlined"
            disabled={openings.length >= 50 || busy}
            onClick={async () => {
              if (!siteRows.length) {
                try {
                  const r = await api.get('/sites');
                  setSiteRows(r.data);
                } catch (e) {
                  setError(errorMessage(e));
                  return;
                }
              }
              setOpenings(rows => [...rows, {site_id: '', date: indianBusinessDate(), total: '', notes: ''}]);
            }}
          >
            + Add existing dues by site
          </Button>
          {!!openings.length && (
            <>
              <Alert severity="info">Existing dues are saved together with the vendor. They do not create new material expenses.</Alert>
              <FormControlLabel
                control={<Checkbox checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />}
                label="I checked that these existing dues have not already been entered"
              />
            </>
          )}
        </>
      )}
    </FormDialog>
  );
}

export function CategoryForm({category, onClose, onSaved}) {
  const [name, setName] = useState(category?.name || '');
  const [active, setActive] = useState(category?.is_active ?? true);
  const {run, busy, error} = useMaterialWrite();
  return (
    <FormDialog
      title={category ? 'Edit category' : 'Add category'}
      onClose={onClose}
      busy={busy}
      error={error}
      onSubmit={() => run(category ? `/categories/${category.id}` : '/categories', {name, is_active: active}, onSaved, category ? 'put' : 'post', false)}
    >
      <Field label="Category name" required value={name} onChange={setName} slotProps={{htmlInput: {maxLength: 100}}} />
      <FormControlLabel control={<Checkbox checked={active} onChange={e => setActive(e.target.checked)} />} label="Active category" />
    </FormDialog>
  );
}

const blankItem = () => ({category_id: '', quantity: '', unit: 'Bags', rate: ''});

export function PurchaseForm({sites, vendors, categories, onClose, onSaved, onRefresh, purchase, onMoreVendors}) {
  const [form, setForm] = useState(
    purchase
      ? {
          date: indianBusinessDate(),
          site_id: purchase.site_id,
          vendor_id: purchase.vendor_id,
          items: purchase.items.map(({category_id, quantity, unit, rate}) => ({
            category_id,
            quantity: String(quantity),
            unit,
            rate: String(rate),
          })),
          invoice: purchase.invoice,
          transport: String(purchase.transport),
          other: String(purchase.other),
          discount: String(purchase.discount),
          initial_payment: '0',
          method: 'Cash',
          reference: '',
          notes: purchase.notes,
        }
      : {
          date: indianBusinessDate(),
          site_id: '',
          vendor_id: '',
          items: [blankItem()],
          invoice: '',
          transport: '0',
          other: '0',
          discount: '0',
          initial_payment: '0',
          method: 'Cash',
          reference: '',
          notes: '',
        },
  );
  const [inline, setInline] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const {run, busy, error, setError} = useMaterialWrite();

  let preview = null;
  let previewError = '';
  try {
    preview = purchasePreview(form);
  } catch (e) {
    previewError = e.message;
  }

  const update = (key, value) => setForm(f => ({...f, [key]: value}));
  const field = key => ({value: form[key], onChange: value => update(key, value)});
  const itemField = (index, key, value) =>
    setForm(f => ({...f, items: f.items.map((i, n) => (n === index ? {...i, [key]: value} : i))}));

  const submit = () => {
    if (!preview || Number(preview.total) < 0 || Number(preview.pending) < 0) {
      setError('Check quantities, charges, discount and initial payment.');
      return;
    }
    const body = {
      ...form,
      site_id: Number(form.site_id),
      vendor_id: Number(form.vendor_id),
      items: form.items.map(i => ({...i, category_id: Number(i.category_id)})),
    };
    if (purchase && (!confirmed || reason.trim().length < 5)) {
      setError('Confirm the correction and provide a reason of at least 5 characters.');
      return;
    }
    run(purchase ? `/purchases/${purchase.id}/correct` : '/purchases', purchase ? {confirmed: true, reason, replacement: body} : body, onSaved);
  };

  return (
    <>
      <FormDialog
        title={purchase ? 'Correct purchase' : 'New purchase'}
        onClose={onClose}
        onSubmit={submit}
        busy={busy}
        error={error}
        submit={purchase ? 'Confirm correction' : 'Save purchase'}
      >
        <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
          <Field
            label="Purchase date"
            type="date"
            required
            {...field('date')}
            slotProps={{inputLabel: {shrink: true}, htmlInput: {max: indianBusinessDate()}}}
          />
          <Choice label="Site" required {...field('site_id')} rows={sites.filter(s => s.is_active)} />
        </Box>

        <Choice label="Vendor" required {...field('vendor_id')} rows={vendors.filter(v => v.is_active)} onLoadMore={onMoreVendors} />

        {form.items.map((item, index) => (
          <Stack key={index} spacing={1.5} sx={{border: `1px solid ${materialColors.line}`, borderRadius: '14px', p: 2, bgcolor: '#ffffff'}}>
            <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
              <Typography fontWeight={700} fontSize={14}>Material {index + 1}</Typography>
              {form.items.length > 1 && (
                <IconButton
                  size="small"
                  aria-label={`Remove item ${index + 1}`}
                  onClick={() => update('items', form.items.filter((_, n) => n !== index))}
                >
                  <Close sx={{fontSize: 18}} />
                </IconButton>
              )}
            </Box>
            <Choice label={`Material ${index + 1}`} required value={item.category_id} onChange={v => itemField(index, 'category_id', v)} rows={categories.filter(c => c.is_active)} />
            <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
              <Amount label={`Quantity ${index + 1}`} required value={item.quantity} onChange={v => itemField(index, 'quantity', v)} />
              <Amount label={`Rate ${index + 1} (₹)`} required value={item.rate} onChange={v => itemField(index, 'rate', v)} />
            </Box>
            <Field
              label={`Unit ${index + 1}`}
              required
              value={item.unit}
              onChange={v => itemField(index, 'unit', v)}
              slotProps={{htmlInput: {list: 'material-unit-options', maxLength: 40}}}
            />
            <Typography sx={{fontSize: 12, color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
              Item cost {inr(preview?.items[index])}
            </Typography>
          </Stack>
        ))}

        <Button
          fullWidth
          variant="outlined"
          sx={{borderStyle: 'dashed', borderColor: '#d4d4d8', bgcolor: '#ffffff', color: materialColors.ink}}
          disabled={form.items.length >= 50}
          onClick={() => update('items', [...form.items, blankItem()])}
        >
          + Add item
        </Button>

        <datalist id="material-unit-options">
          {units.map(unit => <option key={unit} value={unit} />)}
        </datalist>

        <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
          <Amount label="Transport charges (₹)" {...field('transport')} />
          <Amount label="Initial payment (₹)" {...field('initial_payment')} />
        </Box>

        {Number(form.initial_payment) > 0 && <Choice label="Payment method" {...field('method')} rows={methods} />}

        <Box sx={{bgcolor: '#ffffff', color: materialColors.ink, border: `1px solid ${materialColors.line}`, p: 2.25, borderRadius: '14px'}} aria-live="polite">
          <Box sx={{display: 'flex', justifyContent: 'space-between', pb: 1.5, borderBottom: `1px solid ${materialColors.line}`}}>
            <Typography sx={{fontSize: 14, color: materialColors.muted}}>Total cost</Typography>
            <Typography sx={{fontSize: 17, fontWeight: 700, color: materialColors.ink, fontVariantNumeric: 'tabular-nums'}}>{inr(preview?.total)}</Typography>
          </Box>
          <Box sx={{display: 'flex', justifyContent: 'space-between', pt: 1.5}}>
            <Typography sx={{fontSize: 14, color: materialColors.muted}}>Pending</Typography>
            <Typography sx={{fontSize: 16, fontWeight: 700, color: Number(preview?.pending || 0) > 0 ? materialColors.pending : materialColors.paid, fontVariantNumeric: 'tabular-nums'}}>{inr(preview?.pending)}</Typography>
          </Box>
          {previewError && <Typography color="error" sx={{mt: 1, fontSize: 12}}>{previewError}</Typography>}
        </Box>

        <Box component="details">
          <Typography component="summary" sx={{fontSize: 13, fontWeight: 600, color: materialColors.muted, cursor: 'pointer', py: 0.75}}>
            Additional details
          </Typography>
          <Stack spacing={1.75} sx={{pt: 1.25}}>
            <Field label="Invoice / bill number" {...field('invoice')} slotProps={{htmlInput: {maxLength: 100}}} />
            <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
              <Amount label="Other charges (₹)" {...field('other')} />
              <Amount label="Discount (₹)" {...field('discount')} />
            </Box>
            {Number(form.initial_payment) > 0 && (
              <Field label="Payment reference" {...field('reference')} slotProps={{htmlInput: {maxLength: 100}}} />
            )}
            <Field label="Notes" multiline {...field('notes')} slotProps={{htmlInput: {maxLength: 2000}}} />
            <Button variant="outlined" fullWidth onClick={() => setInline('category')}>+ Add material category</Button>
          </Stack>
        </Box>

        {purchase && (
          <>
            <Alert severity="info">
              The original purchase is retained and cancelled today. This replacement is dated today. Reverse associated payments first.
            </Alert>
            <Field label="Correction reason" required value={reason} onChange={setReason} slotProps={{htmlInput: {minLength: 5, maxLength: 500}}} />
            <FormControlLabel
              control={<Checkbox checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />}
              label="I confirm this financial correction"
            />
          </>
        )}
      </FormDialog>
      {inline === 'category' && (
        <CategoryForm
          onClose={() => setInline('')}
          onSaved={async c => {
            await onRefresh();
            itemField(form.items.length - 1, 'category_id', c.id);
            setInline('');
          }}
        />
      )}
    </>
  );
}

export function CorrectionForm({title, path, onClose, onSaved}) {
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const {run, busy, error, setError} = useMaterialWrite();
  return (
    <FormDialog
      title={title}
      onClose={onClose}
      busy={busy}
      error={error}
      submit="Confirm correction"
      onSubmit={() => {
        if (!confirmed || reason.trim().length < 5) {
          setError('Confirm and provide a reason of at least 5 characters.');
          return;
        }
        run(path, {confirmed: true, reason}, onSaved);
      }}
    >
      <Alert severity="warning">This action is recorded today. The original entry and its history will be retained.</Alert>
      <Field label="Correction reason" required value={reason} onChange={setReason} slotProps={{htmlInput: {minLength: 5, maxLength: 500}}} />
      <FormControlLabel control={<Checkbox checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />} label="I confirm this correction" />
    </FormDialog>
  );
}

export function OpeningForm({vendorId, sites, onClose, onSaved, opening}) {
  const [form, setForm] = useState({
    vendor_id: Number(vendorId),
    site_id: opening?.site_id || '',
    date: indianBusinessDate(),
    total: String(opening?.total || ''),
    notes: opening?.notes || '',
    confirmed: false,
  });
  const [reason, setReason] = useState('');
  const {run, busy, error, setError} = useMaterialWrite();
  const field = k => ({value: form[k], onChange: v => setForm(f => ({...f, [k]: v}))});

  return (
    <FormDialog
      title={opening ? 'Correct opening balance' : 'Add existing vendor dues'}
      onClose={onClose}
      busy={busy}
      error={error}
      submit="Confirm opening balance"
      onSubmit={() => {
        if (!form.confirmed) {
          setError('Confirm these are existing dues.');
          return;
        }
        const body = {...form, site_id: Number(form.site_id)};
        run(opening ? `/openings/${opening.id}/correct` : '/openings', opening ? {confirmed: true, reason, replacement: body} : body, onSaved);
      }}
    >
      <Alert severity="info">Existing dues increase outstanding balances. They do not create a material expense or material quantities.</Alert>
      <Choice label="Site" required rows={sites} {...field('site_id')} />
      <Field
        label="Effective date"
        required
        type="date"
        {...field('date')}
        slotProps={{inputLabel: {shrink: true}, htmlInput: {max: indianBusinessDate()}}}
      />
      <Amount label="Opening balance (₹)" required {...field('total')} />
      <Field label="Notes" multiline {...field('notes')} slotProps={{htmlInput: {maxLength: 2000}}} />
      {opening && (
        <>
          <Alert severity="info">Reverse associated payments first. The replacement must use today’s date.</Alert>
          <Field label="Correction reason" required value={reason} onChange={setReason} slotProps={{htmlInput: {minLength: 5, maxLength: 500}}} />
          <Button
            color="error"
            variant="outlined"
            disabled={busy}
            onClick={() => {
              if (!form.confirmed || reason.trim().length < 5) {
                setError('Confirm and provide a correction reason of at least 5 characters.');
                return;
              }
              run(`/openings/${opening.id}/correct`, {confirmed: true, reason}, onSaved);
            }}
          >
            Cancel opening balance
          </Button>
        </>
      )}
      <FormControlLabel
        control={<Checkbox checked={form.confirmed} onChange={e => setForm({...form, confirmed: e.target.checked})} />}
        label="I checked that these dues have not already been entered"
      />
    </FormDialog>
  );
}

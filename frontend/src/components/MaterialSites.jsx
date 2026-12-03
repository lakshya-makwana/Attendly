import React, {useEffect, useState} from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import Apartment from '@mui/icons-material/Apartment';
import ArrowBackIosNew from '@mui/icons-material/ArrowBackIosNew';
import Close from '@mui/icons-material/Close';
import {useNavigate} from 'react-router-dom';
import api from '../api/client';
import {errorMessage, inr, materialColors} from '../utils/materials';
import {formatDateIndian} from '../utils/dateUtils';
import {LedgerHeading, MaterialTotals} from './MaterialSurface';

const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;

const formatItemsSummary = (items = []) =>
  items.length === 1
    ? `${Number(items[0].quantity)} ${items[0].unit}`
    : items.map(i => `${i.category_name} ${Number(i.quantity)} ${i.unit}`).join(', ');

const initialsOf = (name) =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

function SiteLedger({site, onClose}) {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api
      .get('/materials/purchases', {params: {site_id: site.id, start: '2000-01-01', end: '2100-12-31', offset, limit: 30}})
      .then(r => {
        if (alive) {
          setRows(r.data.rows);
          setTotal(r.data.total);
        }
      })
      .catch(e => {
        if (alive) setError(errorMessage(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {alive = false;};
  }, [site.id, offset]);

  const groups = Object.groupBy(rows, p => p.vendor_id);

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={onClose}
      sx={{'& .MuiDialog-container': {alignItems: {xs: 'flex-end', sm: 'center'}}, '& .MuiBackdrop-root': {backdropFilter: 'blur(3px)'}}}
      slotProps={{
        paper: {
          sx: {
            m: {xs: 0, sm: 2},
            width: {xs: '100%', sm: 'calc(100% - 32px)'},
            maxHeight: '92dvh',
            borderRadius: {xs: '20px 20px 0 0', sm: '16px'},
            bgcolor: '#faf9f6',
            overflow: 'hidden',
          },
        },
      }}
    >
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
        <IconButton aria-label="Go back" onClick={onClose}>
          <ArrowBackIosNew sx={{fontSize: 17}} />
        </IconButton>
        <Box sx={{flex: 1, textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', px: 1}}>
          {site.name} materials
        </Box>
        <IconButton aria-label="Close" onClick={onClose}>
          <Close sx={{fontSize: 20}} />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{p: 2.5, pb: 'max(24px, env(safe-area-inset-bottom))'}}>
        <Stack spacing={2} sx={{pt: 0.5}}>
          <MaterialTotals label="Site-wise purchases" total={site.purchases}>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 1.5,
                borderTop: `1px solid ${materialColors.line}`,
                mt: 2,
                pt: 1.75,
              }}
            >
              {[
                ['Vendors', String(site.vendors || 0), materialColors.ink],
                ['Materials', String(site.materials || 0), materialColors.ink],
                ['Due', inr(site.pending), Number(site.pending) > 0 ? materialColors.pending : materialColors.muted],
              ].map(([label, value, color]) => (
                <Box key={label} sx={{minWidth: 0}}>
                  <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase', letterSpacing: '0.06em', mb: 0.4}}>
                    {label}
                  </Typography>
                  <Typography sx={{fontSize: 14, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere'}}>
                    {value}
                  </Typography>
                </Box>
              ))}
            </Box>
          </MaterialTotals>

          <Typography sx={{fontSize: 11, fontWeight: 700, letterSpacing: '0.07em', color: materialColors.muted}}>
            VENDORS SUPPLYING THIS SITE
          </Typography>

          {error && <Alert severity="error">{error}</Alert>}
          {loading ? (
            <Box sx={{display: 'flex', justifyContent: 'center', py: 2}}>
              <CircularProgress size={24} sx={{color: materialColors.ink}} />
            </Box>
          ) : (
            Object.values(groups).map(list => {
              const vendorDue = list.reduce((sum, item) => sum + Number(item.pending || 0), 0);
              return (
                <Card key={list[0].vendor_id}>
                  <Box sx={{p: 2}}>
                    <LedgerHeading
                      chevron={false}
                      title={list[0].vendor}
                      icon={initialsOf(list[0].vendor)}
                      subtitle={`${list.length} ${list.length === 1 ? 'purchase' : 'purchases'}`}
                      trailing={
                        <Box sx={{textAlign: 'right', flexShrink: 0}}>
                          <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase', letterSpacing: '0.05em'}}>
                            {vendorDue > 0 ? 'Due' : 'Status'}
                          </Typography>
                          <Typography sx={{fontSize: 13.5, fontWeight: 700, color: vendorDue > 0 ? materialColors.pending : materialColors.paid, fontVariantNumeric: 'tabular-nums'}}>
                            {vendorDue > 0 ? inr(vendorDue) : 'Paid'}
                          </Typography>
                        </Box>
                      }
                    />
                  </Box>
                  {list.map(p => (
                    <CardActionArea
                      key={p.id}
                      onClick={() => navigate(`/materials/purchases/${p.id}`)}
                      sx={{px: 2, py: 1.5, bgcolor: '#fafafa', borderTop: `1px solid ${materialColors.line}`}}
                    >
                      <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2}}>
                        <Box sx={{minWidth: 0}}>
                          <Typography sx={{fontSize: 13.5, fontWeight: 600, color: materialColors.ink}}>
                            {p.items.map(i => i.category_name).join(', ')}
                          </Typography>
                          <Typography sx={{fontSize: 11.5, color: materialColors.muted, mt: 0.4}}>
                            {formatItemsSummary(p.items)} · {formatDateIndian(p.date)}
                          </Typography>
                        </Box>
                        <Box sx={{textAlign: 'right', flexShrink: 0}}>
                          <Typography sx={{fontSize: 13.5, fontWeight: 700, color: materialColors.ink, fontVariantNumeric: 'tabular-nums'}}>
                            {inr(p.total)}
                          </Typography>
                          <Typography
                            sx={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              mt: 0.4,
                              color: Number(p.pending) ? materialColors.pending : materialColors.paid,
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {Number(p.pending) ? `Due ${inr(p.pending)}` : 'Paid'}
                          </Typography>
                        </Box>
                      </Box>
                    </CardActionArea>
                  ))}
                </Card>
              );
            })
          )}
          {!loading && !rows.length && <Typography variant="body2">No material purchases yet.</Typography>}
          {total > 30 && (
            <Stack direction="row" sx={{justifyContent: 'space-between'}}>
              <Button variant="outlined" size="small" disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 30))}>Previous</Button>
              <Button variant="outlined" size="small" disabled={offset + 30 >= total} onClick={() => setOffset(n => n + 30)}>Next</Button>
            </Stack>
          )}
          <Button variant="outlined" fullWidth onClick={() => navigate(`/materials/report?site_id=${site.id}`)}>
            Export site statement
          </Button>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

export default function MaterialSites({onAdd}) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [site, setSite] = useState(null);

  useEffect(() => {
    let alive = true;
    api
      .get('/materials/sites-overview')
      .then(r => {
        if (alive) setRows(r.data);
      })
      .catch(e => {
        if (alive) setError(errorMessage(e));
      });
    return () => {alive = false;};
  }, []);

  const totalPending = rows?.reduce((n, s) => n + Number(s.pending), 0);
  const totalPurchases = rows?.reduce((n, s) => n + Number(s.purchase_count), 0) || 0;

  return (
    <>
      <Box>
        <Typography sx={{fontSize: 13, color: materialColors.muted, mb: 0.4}}>
          {plural(rows?.filter(s => s.is_active).length || 0, 'active construction site')}
        </Typography>
        <Typography variant="h5">Site-wise materials</Typography>
      </Box>
      <Button variant="contained" fullWidth onClick={onAdd}>+ Add purchase</Button>
      <MaterialTotals label="All site material costs" total={rows?.reduce((n, s) => n + Number(s.purchases), 0)}>
        <Typography sx={{color: materialColors.muted, fontSize: 12, mt: 2, pt: 1.75, borderTop: `1px solid ${materialColors.line}`, fontVariantNumeric: 'tabular-nums'}}>
          {plural(totalPurchases, 'purchase')} · {plural(rows?.length || 0, 'site')} ·{' '}
          <Box component="span" sx={{color: Number(totalPending) > 0 ? materialColors.pending : materialColors.muted, fontWeight: 600}}>
            {inr(totalPending)} due
          </Box>
        </Typography>
      </MaterialTotals>
      {error && <Alert severity="error">{error}</Alert>}
      {!rows && !error && (
        <Box sx={{display: 'flex', justifyContent: 'center', py: 3}}>
          <CircularProgress size={24} sx={{color: materialColors.ink}} />
        </Box>
      )}
      <Stack spacing={1.5}>
        {rows?.map(s => (
          <Card key={s.id}>
            <CardActionArea sx={{p: 2}} onClick={() => setSite(s)}>
              <LedgerHeading
                title={s.name}
                icon={<Apartment fontSize="small" />}
                subtitle={`${plural(s.vendors, 'vendor')} · ${plural(s.materials, 'material')}${s.is_active ? '' : ' · Inactive'}`}
              />
              <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5, mt: 1.75, pt: 1.5, borderTop: `1px solid ${materialColors.line}`}}>
                {[
                  ['Purchased', s.purchases, materialColors.ink],
                  ['Pending', s.pending, Number(s.pending) > 0 ? materialColors.pending : materialColors.muted],
                ].map(([label, value, color]) => (
                  <Box key={label} sx={{minWidth: 0}}>
                    <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase', letterSpacing: '0.06em', mb: 0.4}}>
                      {label}
                    </Typography>
                    <Typography sx={{fontSize: {xs: 13.5, sm: 15}, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere'}}>
                      {inr(value)}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </CardActionArea>
          </Card>
        ))}
      </Stack>
      {site && <SiteLedger site={site} onClose={() => setSite(null)} />}
    </>
  );
}

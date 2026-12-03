import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useNavigate, useLocation, useSearchParams} from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import Apartment from '@mui/icons-material/Apartment';
import Close from '@mui/icons-material/Close';
import Search from '@mui/icons-material/Search';
import MaterialSurface, {LedgerHeading, LedgerNumbers, MaterialTotals} from '../components/MaterialSurface';
import MaterialSites from '../components/MaterialSites';
import api from '../api/client';
import {CategoryForm, Field, PurchaseForm, VendorForm} from '../components/MaterialsForms';
import {errorMessage, inr, materialColors} from '../utils/materials';
import {formatDateIndian} from '../utils/dateUtils';

const statusStyles = {
  Paid: {bgcolor: '#dcfce7', color: '#15803d', border: '1px solid #bbf7d0'},
  'Partially paid': {bgcolor: '#fff7ed', color: '#c2410c', border: '1px solid #fed7aa'},
  Pending: {bgcolor: '#f4f4f5', color: '#52525b', border: '1px solid #e4e4e7'},
};

export const Status = ({value}) => (
  <Chip
    size="small"
    label={value}
    sx={{
      fontWeight: 600,
      fontSize: 12,
      borderRadius: '8px',
      ...(statusStyles[value] || statusStyles.Pending),
    }}
  />
);

export function MoneySummary({values}) {
  return (
    <Box sx={{display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2, py: 1.5}}>
      {values.map(([label, value]) => (
        <Box key={label} sx={{minWidth: 0}}>
          <Typography variant="body2" sx={{color: materialColors.muted}}>{label}</Typography>
          <Typography sx={{fontSize: {xs: '1.05rem', sm: '1.35rem'}, fontWeight: 700, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums'}}>
            {value == null ? '—' : inr(value)}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

export function PurchaseCard({purchase: p}) {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <Card>
      <CardActionArea
        sx={{p: 2}}
        onClick={() => navigate(`/materials/purchases/${p.id}`, {state: {returnTo: location.pathname + location.search}})}
      >
        <LedgerHeading
          icon={<Apartment fontSize="small" />}
          title={p.items.map(i => i.category_name).join(', ')}
          subtitle={`${p.vendor} · ${p.site} · ${formatDateIndian(p.date)}`}
        />
        <LedgerNumbers total={p.total} paid={p.paid} pending={p.pending} />
      </CardActionArea>
    </Card>
  );
}

const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;

const initialsOf = (name) =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

export default function Materials() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [sites, setSites] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [categories, setCategories] = useState([]);
  const [vendorTotal, setVendorTotal] = useState(0);
  const requestVersion = useRef(0);
  const [data, setData] = useState(null);
  const [directory, setDirectory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState('');
  const [editing, setEditing] = useState(null);
  const [success, setSuccess] = useState('');

  const tab = params.get('tab') || 'purchases';
  const offset = Number(params.get('offset') || 0);

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('offset');
    setParams(next);
  };

  const refresh = useCallback(async () => {
    const [s, v, c] = await Promise.all([
      api.get('/sites'),
      api.get('/materials/vendors', {params: {limit: 200}}),
      api.get('/materials/categories'),
    ]);
    setSites(s.data);
    setVendors(v.data.rows);
    setVendorTotal(v.data.total);
    setCategories(c.data);
  }, []);

  const moreVendors = vendors.length < vendorTotal
    ? async () => {
        try {
          const r = await api.get('/materials/vendors', {params: {limit: 200, offset: vendors.length}});
          setVendors(old => [...old, ...r.data.rows]);
        } catch (e) {
          setError(errorMessage(e));
        }
      }
    : undefined;

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) refresh().catch(e => setError(errorMessage(e)));
    });
    return () => {active = false;};
  }, [refresh]);

  const query = params.toString();
  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError('');
    const p = new URLSearchParams(query);
    const activeTab = p.get('tab') || 'purchases';
    try {
      if (activeTab === 'vendors') {
        const r = await api.get('/materials/vendors', {
          params: {search: p.get('search') || '', offset: Number(p.get('offset') || 0), limit: 30},
        });
        if (version === requestVersion.current) setDirectory(r.data);
      } else if (activeTab === 'purchases') {
        const filters = {start: '2000-01-01', end: '2100-12-31', offset: Number(p.get('offset') || 0), limit: 30};
        const r = await api.get('/materials/purchases', {params: filters});
        if (version === requestVersion.current) setData(r.data);
      }
    } catch (e) {
      if (version === requestVersion.current) {
        setError(errorMessage(e));
        setData(null);
        setDirectory(null);
      }
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) load();
    });
    return () => {active = false;};
  }, [load]);

  const visibleSummary = loading ? null : data?.summary;
  const saved = async () => {
    setModal('');
    setEditing(null);
    setSuccess('Saved successfully.');
    await refresh();
    await load();
  };

  const pagination = (total) => (
    <Stack direction="row" gap={1.5} sx={{justifyContent: 'space-between', alignItems: 'center'}}>
      <Button
        variant="outlined"
        size="small"
        disabled={!offset || loading}
        onClick={() => {
          const p = new URLSearchParams(params);
          p.set('offset', String(Math.max(0, offset - 30)));
          setParams(p);
        }}
      >
        Previous
      </Button>
      <Typography sx={{fontSize: 13, color: materialColors.muted, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'}}>
        {offset + 1}–{Math.min(offset + 30, total)} of {total}
      </Typography>
      <Button
        variant="outlined"
        size="small"
        disabled={offset + 30 >= total || loading}
        onClick={() => {
          const p = new URLSearchParams(params);
          p.set('offset', String(offset + 30));
          setParams(p);
        }}
      >
        Next
      </Button>
    </Stack>
  );

  return (
    <MaterialSurface>
      <Tabs
        value={tab}
        onChange={(_, v) => setParams({tab: v})}
        variant="fullWidth"
        sx={{
          bgcolor: '#ffffff',
          mx: {xs: '-16px !important', sm: 0},
          mt: {xs: '-16px !important', sm: 0},
          borderBottom: `1px solid ${materialColors.line}`,
          borderRadius: {xs: 0, sm: '14px'},
          border: {xs: 'none', sm: `1px solid ${materialColors.line}`},
        }}
      >
        <Tab value="purchases" label="Purchases" />
        <Tab value="sites" label="Sites" />
        <Tab value="vendors" label="Vendors" />
      </Tabs>

      {error && <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert>}
      {success && <Alert severity="success" onClose={() => setSuccess('')}>{success}</Alert>}

      {tab === 'purchases' ? (
        <>
          <Box>
            <Typography sx={{fontSize: 13, color: materialColors.muted, mb: 0.4}}>All purchases · All sites</Typography>
            <Typography variant="h5">Purchase overview</Typography>
          </Box>
          <Button variant="contained" fullWidth onClick={() => setModal('purchase')}>+ Add purchase</Button>
          <MaterialTotals total={visibleSummary?.purchases} paid={visibleSummary?.paid} pending={visibleSummary?.pending} />
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 1.5,
              bgcolor: '#ffffff',
              border: `1px solid ${materialColors.line}`,
              borderRadius: '12px',
              px: 2,
              py: 1.25,
            }}
          >
            <Typography sx={{fontSize: 12, color: materialColors.muted}}>
              Current vendor dues · includes opening balances
            </Typography>
            <Typography sx={{fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'}}>
              {visibleSummary ? inr(visibleSummary.current_outstanding) : '—'}
            </Typography>
          </Box>
          {loading ? (
            <Box sx={{display: 'flex', justifyContent: 'center', py: 3}}>
              <CircularProgress size={24} sx={{color: materialColors.ink}} />
            </Box>
          ) : data?.rows.length ? (
            <Stack spacing={1.5}>
              {data.rows.map(p => <PurchaseCard key={p.id} purchase={p} />)}
            </Stack>
          ) : (
            !error && <Alert severity="info">No purchases yet. Add your first purchase.</Alert>
          )}
          {(data?.total || 0) > 30 && pagination(data.total)}
        </>
      ) : tab === 'sites' ? (
        <MaterialSites onAdd={() => setModal('purchase')} />
      ) : (
        <>
          <Box>
            <Typography sx={{fontSize: 13, color: materialColors.muted, mb: 0.4}}>
              {plural(directory?.active_vendors || 0, 'active supplier')}
            </Typography>
            <Typography variant="h5">Vendor directory</Typography>
          </Box>
          <Button fullWidth variant="outlined" onClick={() => setModal('vendor')}>+ Add vendor</Button>
          <MaterialTotals label="Total outstanding" total={loading ? undefined : directory?.current_outstanding}>
            <Typography sx={{color: materialColors.muted, fontSize: 12, mt: 1.5}}>
              Across {plural(directory?.total || 0, 'vendor')} · All history
            </Typography>
          </MaterialTotals>
          <Field
            aria-label="Search vendors"
            placeholder="Search vendors..."
            value={params.get('search') || ''}
            onChange={v => setFilter('search', v)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Search sx={{fontSize: 18, color: materialColors.muted}} />
                  </InputAdornment>
                ),
              },
            }}
          />
          {loading ? (
            <Box sx={{display: 'flex', justifyContent: 'center', py: 3}}>
              <CircularProgress size={24} sx={{color: materialColors.ink}} />
            </Box>
          ) : directory?.rows.length ? (
            <Stack spacing={1.5}>
              {directory.rows.map(v => (
                <Card key={v.id}>
                  <CardActionArea
                    sx={{p: 2}}
                    onClick={() => navigate(`/materials/vendors/${v.id}`, {state: {returnTo: location.pathname + location.search}})}
                  >
                    <LedgerHeading
                      icon={initialsOf(v.name)}
                      title={v.name}
                      subtitle={`${plural(v.summary.sites || 0, 'site')} supplied${v.is_active ? '' : ' · Inactive'}`}
                    />
                    <LedgerNumbers total={v.summary.purchases} paid={v.summary.payments} pending={v.summary.outstanding} />
                  </CardActionArea>
                </Card>
              ))}
            </Stack>
          ) : (
            !error && <Alert severity="info">No vendors found. Add a vendor to begin.</Alert>
          )}
          {(directory?.total || 0) > 30 && pagination(directory.total)}
        </>
      )}

      <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25}}>
        <Button variant="outlined" onClick={() => setModal('categories')}>Categories</Button>
        <Button variant="outlined" onClick={() => navigate('/materials/report')}>Export report</Button>
      </Box>

      {modal === 'purchase' && (
        <PurchaseForm
          sites={sites}
          vendors={vendors}
          categories={categories}
          onMoreVendors={moreVendors}
          onClose={() => setModal('')}
          onSaved={saved}
          onRefresh={refresh}
        />
      )}
      {modal === 'vendor' && <VendorForm sites={sites} onClose={() => setModal('')} onSaved={saved} />}
      {modal === 'categories' && (
        <Dialog
          open
          fullWidth
          maxWidth="sm"
          onClose={() => setModal('')}
          sx={{'& .MuiDialog-container': {alignItems: {xs: 'flex-end', sm: 'center'}}, '& .MuiBackdrop-root': {backdropFilter: 'blur(3px)'}}}
          slotProps={{
            paper: {
              sx: {
                m: {xs: 0, sm: 2},
                width: {xs: '100%', sm: 'calc(100% - 32px)'},
                maxHeight: '85dvh',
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
              px: 2.5,
              py: 1.75,
              bgcolor: '#ffffff',
              borderBottom: `1px solid ${materialColors.line}`,
              fontSize: 17,
              fontWeight: 700,
            }}
          >
            Material categories
            <IconButton aria-label="Close" onClick={() => setModal('')}>
              <Close sx={{fontSize: 20}} />
            </IconButton>
          </DialogTitle>
          <DialogContent sx={{p: 2.5, pb: 'max(24px, env(safe-area-inset-bottom))'}}>
            <Stack spacing={1.5} sx={{pt: 0.5}}>
              <Button
                variant="contained"
                fullWidth
                onClick={() => {
                  setEditing(null);
                  setModal('category');
                }}
              >
                + Add category
              </Button>
              <Card>
                {categories.map((c, index) => (
                  <Box
                    key={c.id}
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 1.5,
                      px: 2,
                      py: 1.25,
                      borderTop: index > 0 ? `1px solid ${materialColors.line}` : 'none',
                    }}
                  >
                    <Typography sx={{fontSize: 14, fontWeight: 600, color: c.is_active ? materialColors.ink : materialColors.muted}}>
                      {c.name}{!c.is_active ? ' · Inactive' : ''}
                    </Typography>
                    <Button
                      variant="outlined"
                      size="small"
                      sx={{minHeight: 34, px: 1.5}}
                      onClick={() => {
                        setEditing(c);
                        setModal('category');
                      }}
                    >
                      Edit
                    </Button>
                  </Box>
                ))}
              </Card>
            </Stack>
          </DialogContent>
        </Dialog>
      )}
      {modal === 'category' && <CategoryForm category={editing} onClose={() => setModal('categories')} onSaved={saved} />}
    </MaterialSurface>
  );
}

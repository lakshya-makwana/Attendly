import React, {useState, useEffect, useCallback} from 'react';
import {useNavigate, useSearchParams} from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CircularProgress,
  FormControl,
  IconButton,
  MenuItem,
  Select,
  Snackbar,
  Typography,
} from '@mui/material';
import {
  ChevronLeft as PrevIcon,
  ChevronRight as NextIcon,
  LocationCityOutlined as SitesIcon,
} from '@mui/icons-material';
import api from '../api/client';
import SiteExpenseReportDialog from '../components/SiteExpenseReportDialog';
import {inr, materialColors} from '../utils/materials';
import {formatDateIndian} from '../utils/dateUtils';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SiteAnalytics = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const currentDate = new Date();

  const initialYear = parseInt(searchParams.get('year'), 10) || currentDate.getFullYear();
  const initialMonth = parseInt(searchParams.get('month'), 10) || currentDate.getMonth() + 1;
  const initialScope = searchParams.get('scope') === 'lifetime' ? 'lifetime' : 'month';

  const [scope, setScope] = useState(initialScope);
  const [selectedYear, setSelectedYear] = useState(initialYear);
  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [loading, setLoading] = useState(true);

  const [selectedSite, setSelectedSite] = useState(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [snackbar, setSnackbar] = useState({open: false, message: '', severity: 'success'});

  const fetchAnalytics = useCallback(async (year, month, activeScope) => {
    try {
      setLoading(true);
      const res = await api.get('/sites/analytics', {
        params: {year, month, scope: activeScope},
      });
      setAnalyticsData(res.data);
    } catch {
      setSnackbar({open: true, message: 'Failed to load site analytics.', severity: 'error'});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAnalytics(selectedYear, selectedMonth, scope);
  }, [selectedYear, selectedMonth, scope, fetchAnalytics]);

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedMonth(12);
      setSelectedYear(y => y - 1);
    } else {
      setSelectedMonth(m => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedMonth(1);
      setSelectedYear(y => y + 1);
    } else {
      setSelectedMonth(m => m + 1);
    }
  };

  const handleOpenDetail = site => {
    setSelectedSite(site);
    setDetailModalOpen(true);
  };

  const periodLabel = scope === 'lifetime'
    ? 'Lifetime (All History)'
    : `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`;

  const totalLabour = Number(analyticsData?.total_labour_expense || 0);
  const totalMaterial = Number(analyticsData?.material_expenses || 0);
  const totalCombined = Number(analyticsData?.combined_expenses || 0);
  const overallHasBar = totalCombined > 0 && totalLabour >= 0 && totalMaterial >= 0;
  const overallLabourPct = overallHasBar ? Math.round((totalLabour / totalCombined) * 100) : 0;
  const totalVendorDues = Number(analyticsData?.current_vendor_dues || 0);
  const unassignedLabour = Number(analyticsData?.unassigned_labour_expense || 0);

  return (
    <Box sx={{display: 'flex', flexDirection: 'column', gap: 2, maxWidth: 1200, width: '100%', mx: 'auto', pb: {xs: 4, sm: 6}}}>
      {/* 1. Site Analytics Heading + Manage Sites Action */}
      <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, pt: 0.5}}>
        <Typography sx={{fontWeight: 800, fontSize: {xs: '1.35rem', sm: '1.5rem'}, color: '#09090b', letterSpacing: '-0.02em', lineHeight: 1.2}}>
          Site Analytics
        </Typography>

        <Button
          variant="outlined"
          onClick={() => navigate('/sites')}
          startIcon={<SitesIcon sx={{fontSize: 16}} />}
          sx={{
            color: '#09090b',
            borderColor: '#e4e4e7',
            fontSize: '0.775rem',
            fontWeight: 600,
            borderRadius: '10px',
            bgcolor: '#ffffff',
            minHeight: 38,
            px: 2,
            flexShrink: 0,
            touchAction: 'manipulation',
            transition: 'transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease-out',
            '@media (hover: hover) and (pointer: fine)': {
              '&:hover': {bgcolor: '#f4f4f5', borderColor: '#d4d4d8'},
            },
            '&:active': {transform: 'scale(0.97)'},
          }}
        >
          Manage Sites
        </Button>
      </Box>

      {/* 2. Month/Year Selector & 3. Compact Monthly/Lifetime Selection */}
      <Box sx={{display: 'flex', flexDirection: {xs: 'column', sm: 'row'}, gap: 1.25, alignItems: {sm: 'center'}, justifyContent: 'space-between'}}>
        {scope === 'month' ? (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              px: {xs: 1.5, sm: 2},
              py: 0.65,
              bgcolor: '#ffffff',
              borderRadius: '10px',
              border: '1px solid #e4e4e7',
              flex: {sm: 1},
              maxWidth: {sm: 340},
            }}
          >
            <IconButton
              onClick={handlePrevMonth}
              disabled={loading}
              size="small"
              aria-label="Previous Month"
              sx={{color: '#71717a', width: 34, height: 34}}
            >
              <PrevIcon sx={{fontSize: 20}} />
            </IconButton>

            <Box sx={{display: 'flex', alignItems: 'center', gap: 1}}>
              <FormControl size="small" variant="standard">
                <Select
                  disableUnderline
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(e.target.value)}
                  sx={{fontWeight: 700, fontSize: {xs: '0.875rem', sm: '0.925rem'}, color: '#09090b', '& .MuiSelect-select': {py: 0.25}}}
                >
                  {MONTH_NAMES.map((name, i) => (
                    <MenuItem key={i + 1} value={i + 1} sx={{fontSize: '0.8125rem'}}>{name}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl size="small" variant="standard">
                <Select
                  disableUnderline
                  value={selectedYear}
                  onChange={e => setSelectedYear(e.target.value)}
                  sx={{fontWeight: 700, fontSize: {xs: '0.875rem', sm: '0.925rem'}, color: '#09090b', '& .MuiSelect-select': {py: 0.25}}}
                >
                  {[2024, 2025, 2026, 2027].map(y => (
                    <MenuItem key={y} value={y} sx={{fontSize: '0.8125rem'}}>{y}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>

            <IconButton
              onClick={handleNextMonth}
              disabled={loading}
              size="small"
              aria-label="Next Month"
              sx={{color: '#71717a', width: 34, height: 34}}
            >
              <NextIcon sx={{fontSize: 20}} />
            </IconButton>
          </Box>
        ) : (
          <Box
            sx={{
              px: 2,
              py: 1,
              bgcolor: '#ffffff',
              borderRadius: '10px',
              border: '1px solid #e4e4e7',
              fontSize: '0.8125rem',
              fontWeight: 600,
              color: '#09090b',
              textAlign: {xs: 'center', sm: 'left'},
              flex: {sm: 1},
              maxWidth: {sm: 340},
            }}
          >
            All history{analyticsData?.period_end ? ` · Up to ${formatDateIndian(analyticsData.period_end)}` : ''}
          </Box>
        )}

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            p: 0.35,
            bgcolor: '#f4f4f5',
            borderRadius: '10px',
            border: '1px solid #e4e4e7',
            width: {xs: '100%', sm: 220},
            flexShrink: 0,
          }}
        >
          {[
            ['month', 'Monthly'],
            ['lifetime', 'Lifetime'],
          ].map(([key, label]) => {
            const active = scope === key;
            return (
              <Box
                key={key}
                component="button"
                type="button"
                onClick={() => setScope(key)}
                sx={{
                  border: 0,
                  borderRadius: '8px',
                  py: 0.75,
                  px: 1.5,
                  fontSize: '0.8125rem',
                  fontWeight: active ? 700 : 500,
                  color: active ? '#ffffff' : '#52525b',
                  bgcolor: active ? '#09090b' : 'transparent',
                  cursor: 'pointer',
                  transition: 'background-color 140ms ease-out, color 140ms ease-out',
                  touchAction: 'manipulation',
                }}
              >
                {label}
              </Box>
            );
          })}
        </Box>
      </Box>

      {/* 4. Black Financial Summary Card + 5. Compact Workforce Summary + 6. All-Time Vendor Dues */}
      {analyticsData && (
        <Box sx={{display: 'flex', flexDirection: 'column', gap: 1.25}}>
          <Card
            elevation={0}
            sx={{
              bgcolor: '#09090b',
              color: '#ffffff',
              borderRadius: '16px',
              p: {xs: 2, sm: 2.5},
              border: '1px solid #09090b',
            }}
          >
            <Typography sx={{fontSize: '0.75rem', fontWeight: 600, color: '#a1a1aa', textTransform: 'uppercase', letterSpacing: '0.05em'}}>
              Total expenses
            </Typography>
            <Typography sx={{color: '#ffffff', fontWeight: 800, fontSize: {xs: '1.85rem', sm: '2.1rem'}, letterSpacing: '-0.03em', mt: 0.4, fontVariantNumeric: 'tabular-nums', lineHeight: 1.15}}>
              {inr(totalCombined)}
            </Typography>

            {overallHasBar && (
              <Box sx={{display: 'flex', height: 5, borderRadius: 99, overflow: 'hidden', bgcolor: 'rgba(255,255,255,0.16)', mt: 1.5}}>
                {totalLabour > 0 && (
                  <Box sx={{width: `${overallLabourPct}%`, minWidth: 3, bgcolor: '#ffffff'}} />
                )}
                {totalMaterial > 0 && (
                  <Box sx={{flex: 1, bgcolor: '#71717a'}} />
                )}
              </Box>
            )}

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 2,
                mt: 1.5,
                pt: 1.5,
                borderTop: '1px solid rgba(255,255,255,0.14)',
              }}
            >
              <Box>
                <Typography sx={{fontSize: '0.75rem', color: '#a1a1aa'}}>Labour expenses</Typography>
                <Typography sx={{color: '#ffffff', fontSize: '1rem', fontWeight: 700, mt: 0.25, fontVariantNumeric: 'tabular-nums'}}>
                  {inr(totalLabour)}
                </Typography>
              </Box>
              <Box>
                <Typography sx={{fontSize: '0.75rem', color: '#a1a1aa'}}>Material expenses</Typography>
                <Typography sx={{color: '#ffffff', fontSize: '1rem', fontWeight: 700, mt: 0.25, fontVariantNumeric: 'tabular-nums'}}>
                  {inr(totalMaterial)}
                </Typography>
              </Box>
            </Box>
          </Card>

          {/* 5. One compact workforce summary */}
          <Card
            elevation={0}
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              borderRadius: '12px',
              border: '1px solid #e4e4e7',
              bgcolor: '#ffffff',
              overflow: 'hidden',
            }}
          >
            {[
              ['Active sites', analyticsData.total_sites_used || 0],
              ['Unique workers', analyticsData.total_unique_workers || 0],
              ['Work units', parseFloat(analyticsData.total_work_units || 0).toFixed(1)],
            ].map(([label, val], idx) => (
              <Box
                key={label}
                sx={{
                  px: {xs: 1.25, sm: 2},
                  py: 1.35,
                  borderRight: idx < 2 ? '1px solid #f4f4f5' : 0,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 0.4,
                }}
              >
                <Typography sx={{color: '#71717a', fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em'}}>
                  {label}
                </Typography>
                <Typography sx={{color: '#09090b', fontWeight: 800, fontSize: {xs: '1.1rem', sm: '1.25rem'}, mt: 0.25, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2}}>
                  {val}
                </Typography>
              </Box>
            ))}
          </Card>

          {/* 6. Outstanding vendor dues (all-time) */}
          <Card
            elevation={0}
            sx={{
              px: {xs: 1.5, sm: 2},
              py: 1.35,
              borderRadius: '12px',
              border: '1px solid #e4e4e7',
              bgcolor: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1.5,
            }}
          >
            <Box>
              <Typography sx={{color: '#09090b', fontSize: '0.8125rem', fontWeight: 600}}>
                Outstanding vendor dues
              </Typography>
              <Typography sx={{color: '#71717a', fontSize: '0.6875rem'}}>
                All-time unpaid balance across all sites
              </Typography>
            </Box>
            <Typography
              sx={{
                fontWeight: 800,
                fontSize: {xs: '1.05rem', sm: '1.15rem'},
                color: totalVendorDues > 0 ? materialColors.pending : '#09090b',
                fontVariantNumeric: 'tabular-nums',
                flexShrink: 0,
              }}
            >
              {inr(totalVendorDues)}
            </Typography>
          </Card>

          {unassignedLabour > 0 && (
            <Typography sx={{fontSize: '0.75rem', color: '#71717a', px: 0.5, fontVariantNumeric: 'tabular-nums'}}>
              Note: {inr(unassignedLabour)} in labour attendance is not assigned to a site.
            </Typography>
          )}
        </Box>
      )}

      {/* Sites Breakdown Cards Stream */}
      {loading ? (
        <Box sx={{display: 'flex', justifyContent: 'center', py: 6}}>
          <CircularProgress size={30} sx={{color: '#09090b'}} />
        </Box>
      ) : !analyticsData || analyticsData.sites.length === 0 ? (
        <Alert
          severity="info"
          sx={{borderRadius: '12px', bgcolor: '#ffffff', color: '#09090b', border: '1px solid #e4e4e7', fontSize: '0.8125rem'}}
        >
          No work sites configured.
        </Alert>
      ) : (
        <Box sx={{display: 'grid', gridTemplateColumns: {xs: '1fr', md: 'repeat(2, 1fr)'}, gap: 1.5}}>
          {analyticsData.sites.map(site => {
            const labour = Number(site.total_labour_expense || 0);
            const material = Number(site.material_expenses || 0);
            const combined = Number(site.combined_expenses || 0);
            const showBar = combined > 0 && labour >= 0 && material >= 0;
            const labourPct = showBar ? Math.round((labour / combined) * 100) : 0;

            return (
              <Card
                key={site.site_id}
                elevation={0}
                sx={{
                  borderRadius: '14px',
                  border: '1px solid #e4e4e7',
                  bgcolor: '#ffffff',
                  p: {xs: 1.75, sm: 2},
                  opacity: site.is_active ? 1 : 0.72,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1.5,
                  transition: 'border-color 140ms ease-out',
                  '@media (hover: hover) and (pointer: fine)': {
                    '&:hover': {borderColor: '#d4d4d8'},
                  },
                }}
              >
                {/* Header + Single Primary Action */}
                <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5}}>
                  <Box sx={{minWidth: 0, flex: 1}}>
                    <Typography
                      title={site.site_name}
                      sx={{fontWeight: 700, fontSize: '0.95rem', color: '#09090b', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}
                    >
                      {site.site_name}{!site.is_active ? ' · Inactive' : ''}
                    </Typography>
                    {site.address && (
                      <Typography
                        title={site.address}
                        sx={{color: '#71717a', fontSize: '0.75rem', mt: 0.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}
                      >
                        {site.address}
                      </Typography>
                    )}
                  </Box>

                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => handleOpenDetail(site)}
                    sx={{
                      fontSize: '0.75rem',
                      px: 1.5,
                      minHeight: 36,
                      borderRadius: '10px',
                      borderColor: '#e4e4e7',
                      color: '#09090b',
                      fontWeight: 600,
                      flexShrink: 0,
                      transition: 'transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease-out',
                      '@media (hover: hover) and (pointer: fine)': {
                        '&:hover': {bgcolor: '#f4f4f5', borderColor: '#d4d4d8'},
                      },
                      '&:active': {transform: 'scale(0.97)'},
                    }}
                  >
                    View Report
                  </Button>
                </Box>

                {/* Prominent Monochrome Total Site Cost + Aligned Labour/Material 2-col */}
                <Box sx={{bgcolor: '#fafafa', border: '1px solid #f4f4f5', borderRadius: '12px', p: 1.5}}>
                  <Typography sx={{fontSize: '0.6875rem', fontWeight: 600, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.04em'}}>
                    Total site cost
                  </Typography>
                  <Typography sx={{fontWeight: 800, fontSize: '1.35rem', color: '#09090b', mt: 0.25, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em'}}>
                    {inr(combined)}
                  </Typography>

                  {showBar && (
                    <Box sx={{display: 'flex', height: 4, borderRadius: 4, overflow: 'hidden', bgcolor: '#e4e4e7', mt: 1}}>
                      <Box sx={{width: `${labourPct}%`, bgcolor: '#09090b'}} />
                      <Box sx={{width: `${100 - labourPct}%`, bgcolor: '#a1a1aa'}} />
                    </Box>
                  )}

                  <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5, mt: 1.25, pt: 1, borderTop: '1px solid #e4e4e7'}}>
                    <Box>
                      <Typography sx={{fontSize: '0.6875rem', color: '#71717a', fontWeight: 500}}>Labour cost</Typography>
                      <Typography sx={{fontSize: '0.875rem', fontWeight: 700, color: '#09090b', fontVariantNumeric: 'tabular-nums'}}>
                        {inr(labour)}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography sx={{fontSize: '0.6875rem', color: '#71717a', fontWeight: 500}}>Material cost</Typography>
                      <Typography sx={{fontSize: '0.875rem', fontWeight: 700, color: '#09090b', fontVariantNumeric: 'tabular-nums'}}>
                        {inr(material)}
                      </Typography>
                    </Box>
                  </Box>
                </Box>

                {/* Compact Workforce Summary Footer (detailed payments/dues live inside Site Expense Report) */}
                <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, fontSize: '0.75rem', color: '#71717a', fontVariantNumeric: 'tabular-nums'}}>
                  <span>
                    Workers: <strong style={{color: '#09090b'}}>{site.unique_worker_count}</strong>
                  </span>
                  <span>
                    Work units: <strong style={{color: '#09090b'}}>{parseFloat(site.total_work_units).toFixed(1)}</strong>
                  </span>
                </Box>
              </Card>
            );
          })}
        </Box>
      )}

      {/* Combined Site Expense Report Dialog */}
      <SiteExpenseReportDialog
        open={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        site={selectedSite}
        periodStart={analyticsData?.period_start}
        periodEnd={analyticsData?.period_end}
        periodLabel={periodLabel}
        monthName={scope === 'lifetime' ? 'Lifetime' : MONTH_NAMES[selectedMonth - 1]}
        year={selectedYear}
        onOpenVendorLedger={vendorId => {
          setDetailModalOpen(false);
          navigate(
            `/materials/report?vendor_id=${vendorId}&start=${analyticsData?.period_start || ''}&end=${analyticsData?.period_end || ''}`,
          );
        }}
        onNotify={notice => setSnackbar({open: true, ...notice})}
      />

      <Snackbar
        open={snackbar.open}
        autoHideDuration={3500}
        onClose={() => setSnackbar(prev => ({...prev, open: false}))}
        anchorOrigin={{vertical: 'top', horizontal: 'center'}}
      >
        <Alert severity={snackbar.severity || 'info'} sx={{width: '100%', borderRadius: 2, fontWeight: 600}}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default SiteAnalytics;

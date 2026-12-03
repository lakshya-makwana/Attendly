import React from 'react';
import {Box, Stack, Typography} from '@mui/material';
import {createTheme, ThemeProvider} from '@mui/material/styles';
import ChevronRight from '@mui/icons-material/ChevronRight';
import {inr, materialColors} from '../utils/materials';

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

const theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#000000',
      light: '#27272a',
      dark: '#000000',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#71717a',
      contrastText: '#ffffff',
    },
    success: {
      main: '#16a34a',
      dark: '#15803d',
    },
    warning: {
      main: '#d97706',
      light: '#f59e0b',
    },
    error: {
      main: '#dc2626',
    },
    text: {
      primary: materialColors.ink,
      secondary: materialColors.muted,
    },
    background: {
      default: '#faf9f6',
      paper: '#ffffff',
    },
    divider: materialColors.line,
  },
  typography: {
    fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    button: {textTransform: 'none', fontWeight: 600},
    h5: {fontWeight: 800, letterSpacing: '-0.025em', color: materialColors.ink},
    h6: {fontWeight: 700, letterSpacing: '-0.015em', color: materialColors.ink},
  },
  components: {
    MuiButton: {
      defaultProps: {disableElevation: true},
      styleOverrides: {
        root: {
          minHeight: 44,
          borderRadius: 12,
          padding: '10px 16px',
          lineHeight: 1.25,
          transition: `transform 150ms ${EASE_OUT}, background-color 150ms ease-out, border-color 150ms ease-out, color 150ms ease-out`,
          '&:active': {transform: 'scale(0.97)'},
          '@media (prefers-reduced-motion: reduce)': {
            transition: 'none',
            '&:active': {transform: 'none'},
          },
        },
        containedPrimary: {
          backgroundColor: '#000000',
          color: '#ffffff',
          '@media (hover: hover) and (pointer: fine)': {
            '&:hover': {backgroundColor: '#27272a'},
          },
        },
        outlined: {
          borderColor: materialColors.line,
          backgroundColor: '#ffffff',
          color: materialColors.ink,
          '@media (hover: hover) and (pointer: fine)': {
            '&:hover': {borderColor: '#a1a1aa', backgroundColor: materialColors.subtle},
          },
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          transition: `transform 140ms ${EASE_OUT}, background-color 140ms ease-out`,
          '&:active': {transform: 'scale(0.95)'},
          '@media (hover: hover) and (pointer: fine)': {
            '&:hover': {backgroundColor: materialColors.subtle},
          },
          '@media (prefers-reduced-motion: reduce)': {
            transition: 'none',
            '&:active': {transform: 'none'},
          },
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 16,
          border: `1px solid ${materialColors.line}`,
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.03)',
          backgroundColor: '#ffffff',
        },
      },
    },
    MuiCardActionArea: {
      styleOverrides: {
        root: {
          transition: `background-color 140ms ease-out, transform 140ms ${EASE_OUT}`,
          '&:active': {transform: 'scale(0.985)'},
          '@media (hover: hover) and (pointer: fine)': {
            '&:hover': {backgroundColor: '#fafafa'},
          },
          '@media (prefers-reduced-motion: reduce)': {
            transition: 'none',
            '&:active': {transform: 'none'},
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 11,
          backgroundColor: '#ffffff',
          minHeight: 46,
          '& fieldset': {borderColor: materialColors.line, transition: 'border-color 140ms ease-out'},
          '@media (hover: hover) and (pointer: fine)': {
            '&:hover fieldset': {borderColor: '#a1a1aa'},
          },
          '&.Mui-focused fieldset': {borderColor: materialColors.ink, borderWidth: '1.5px'},
        },
        input: {padding: '11px 12px', fontSize: 16},
      },
    },
    MuiAccordion: {
      styleOverrides: {
        root: {
          border: `1px solid ${materialColors.line}`,
          borderRadius: '14px !important',
          boxShadow: 'none',
          overflow: 'hidden',
          backgroundColor: '#ffffff',
          '&:before': {display: 'none'},
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          minHeight: 50,
          color: materialColors.muted,
          fontSize: 14,
          transition: 'color 140ms ease-out',
          '&.Mui-selected': {color: materialColors.ink, fontWeight: 700},
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        indicator: {height: 2.5, borderRadius: 3, backgroundColor: materialColors.ink},
      },
    },
  },
});

export default function MaterialSurface({children, ...props}) {
  return (
    <ThemeProvider theme={theme}>
      <Stack
        spacing={2.25}
        sx={{
          maxWidth: 720,
          mx: 'auto',
          color: materialColors.ink,
          '& input, & textarea, & .MuiSelect-select': {fontSize: 16},
          ...props.sx,
        }}
      >
        {children}
      </Stack>
    </ThemeProvider>
  );
}

export function MaterialTotals({total, paid, pending, label = 'Total purchases', children}) {
  return (
    <Box
      sx={{
        bgcolor: '#ffffff',
        color: materialColors.ink,
        border: `1px solid ${materialColors.line}`,
        borderRadius: '20px',
        p: 2.5,
      }}
    >
      <Typography sx={{color: materialColors.muted, fontSize: 12, fontWeight: 600, mb: 0.75}}>{label}</Typography>
      <Typography
        sx={{
          color: materialColors.ink,
          fontSize: {xs: 28, sm: 30},
          fontWeight: 800,
          letterSpacing: '-0.03em',
          lineHeight: 1.18,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {total == null ? '—' : inr(total)}
      </Typography>
      {paid != null && (
        <Box sx={{mt: 2.25}}>
          {[
            ['Paid', paid, materialColors.paid, materialColors.paid],
            ['Pending', pending, Number(pending) > 0 ? materialColors.pending : materialColors.muted, Number(pending) > 0 ? materialColors.pending : materialColors.muted],
          ].map(([name, amount, barColor, valueColor]) => (
            <Box key={name} sx={{mt: 1.5}}>
              <Box sx={{display: 'flex', justifyContent: 'space-between', mb: 0.7, fontSize: 12}}>
                <span style={{color: materialColors.muted, fontWeight: 500}}>{name}</span>
                <Box component="strong" sx={{color: valueColor, fontVariantNumeric: 'tabular-nums', fontWeight: 700}}>{inr(amount)}</Box>
              </Box>
              <Box sx={{height: 5, bgcolor: '#e4e4e7', borderRadius: 8, overflow: 'hidden'}}>
                <Box
                  sx={{
                    height: '100%',
                    width: `${Number(total) > 0 ? Math.min(100, Math.max(0, (Number(amount) / Number(total)) * 100)) : 0}%`,
                    bgcolor: barColor,
                    borderRadius: 8,
                    transition: `width 240ms ${EASE_OUT}`,
                    '@media (prefers-reduced-motion: reduce)': {transition: 'none'},
                  }}
                />
              </Box>
            </Box>
          ))}
        </Box>
      )}
      {children}
    </Box>
  );
}

export function LedgerNumbers({total, paid, pending}) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
        gap: 1,
        borderTop: `1px solid ${materialColors.line}`,
        pt: 1.5,
        mt: 1.5,
      }}
    >
      {[
        ['Total', total, materialColors.ink],
        ['Paid', paid, materialColors.paid],
        ['Pending', pending, Number(pending) > 0 ? materialColors.pending : materialColors.muted],
      ].map(([label, value, color]) => (
        <Box key={label} sx={{minWidth: 0}}>
          <Typography sx={{fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: materialColors.muted, mb: 0.4}}>
            {label}
          </Typography>
          <Typography sx={{fontSize: {xs: 12.5, sm: 14.5}, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere'}}>
            {inr(value)}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

export function LedgerHeading({icon, title, subtitle, chevron = true, trailing = null}) {
  return (
    <Box sx={{display: 'flex', alignItems: 'center', gap: 1.5}}>
      <Box
        sx={{
          width: 42,
          height: 42,
          borderRadius: '11px',
          bgcolor: materialColors.subtle,
          color: materialColors.ink,
          display: 'grid',
          placeItems: 'center',
          fontWeight: 700,
          fontSize: 14,
          flexShrink: 0,
        }}
      >
        {icon}
      </Box>
      <Box sx={{minWidth: 0, flex: 1}}>
        <Typography sx={{fontWeight: 700, fontSize: 15, color: materialColors.ink, overflowWrap: 'anywhere', lineHeight: 1.3}}>
          {title}
        </Typography>
        <Typography sx={{fontSize: 12, color: materialColors.muted, mt: 0.3, overflowWrap: 'anywhere'}}>
          {subtitle}
        </Typography>
      </Box>
      {trailing}
      {chevron && <ChevronRight sx={{fontSize: 20, color: '#a1a1aa', flexShrink: 0}} />}
    </Box>
  );
}

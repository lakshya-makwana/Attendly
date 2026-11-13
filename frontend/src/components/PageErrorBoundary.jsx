import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { isChunkLoadError, reloadApp, tryAutomaticReload } from '../utils/chunkRecovery';

/**
 * Catches errors while loading or rendering one page, so a failed page never leaves a blank screen.
 * - A page file that cannot be downloaded (offline, or removed by a newer deployment) triggers at most one
 *   automatic reload per cooldown period; after that the user gets "Try again" and "Reload app".
 * - "Try again" re-imports the page (onRetry gives the page a fresh lazy component). Some browsers
 *   (Chromium) remember a failed module download, so if the page still fails after the user asked to try
 *   again, the app reloads instead - always user-initiated, so it can never loop.
 * - Any other error shows the same screen instead of unmounting the whole app.
 */
class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, reloading: false };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    if (isChunkLoadError(error) && (this.props.retriedByUser || tryAutomaticReload())) {
      this.setState({ reloading: true });
      if (this.props.retriedByUser) reloadApp();
      return;
    }
    console.error('Page failed to load:', error);
  }

  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;

    const chunkError = isChunkLoadError(error);
    return (
      <Box role="alert" sx={{ py: 8, px: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, textAlign: 'center' }}>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>
          {reloading ? 'Updating Attendly…' : chunkError ? "This page couldn't load" : 'Something went wrong on this page'}
        </Typography>
        {!reloading && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 360 }}>
              {chunkError
                ? 'Check your internet connection and try again. Your saved data is safe.'
                : 'Try again. If it keeps happening, reload the app. Your saved data is safe.'}
            </Typography>
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button variant="contained" onClick={this.props.onRetry}>Try again</Button>
              <Button variant="outlined" onClick={reloadApp}>Reload app</Button>
            </Box>
          </>
        )}
      </Box>
    );
  }
}

export default PageErrorBoundary;

/** Browser-only request ownership. Invalidate even when an API ignores abort (e.g. geolocation). */
export class LatestLocationRequest {
  private active: AbortController | null = null;
  begin(): AbortController {
    this.cancel();
    this.active = new AbortController();
    return this.active;
  }
  current(request: AbortController): boolean {
    return this.active === request && !request.signal.aborted;
  }
  cancel(): void {
    this.active?.abort();
    this.active = null;
  }
}

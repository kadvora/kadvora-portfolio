declare namespace App {
  interface Locals {
    settings: import('./lib/admin/settings').Settings;
    clientIp: string;
    originHost: string;
  }
}

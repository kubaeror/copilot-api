/**
 * URL Helpers for GitHub Enterprise Support
 * PR #128: Add GitHub Enterprise Server/Cloud support (@jkorsvik)
 *
 * Provides functions to normalize URLs and determine API endpoints
 * for both github.com and enterprise instances.
 */

import { state } from "./state"

/**
 * Normalizes a domain by stripping protocol and trailing slashes
 * @example normalizeDomain("https://github.example.com/") => "github.example.com"
 */
export function normalizeDomain(url: string): string {
  return url
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "")
    .toLowerCase()
}

/**
 * Returns the base GitHub URL for OAuth endpoints
 * @returns github.com or the enterprise domain
 */
export function githubBaseUrl(): string {
  if (state.enterpriseUrl) {
    return `https://${normalizeDomain(state.enterpriseUrl)}`
  }
  return "https://github.com"
}

/**
 * Returns the GitHub API base URL
 * @returns api.github.com or api.{enterprise}
 */
export function githubApiBaseUrl(): string {
  if (state.enterpriseUrl) {
    const domain = normalizeDomain(state.enterpriseUrl)
    return `https://api.${domain}`
  }
  return "https://api.github.com"
}

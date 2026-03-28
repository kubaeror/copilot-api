import consola from "consola"
import fs from "node:fs/promises"

import { PATHS } from "~/lib/paths"
import { getCopilotToken } from "~/services/github/get-copilot-token"
import { getDeviceCode } from "~/services/github/get-device-code"
import { getGitHubUser } from "~/services/github/get-user"
import { pollAccessToken } from "~/services/github/poll-access-token"

import { HTTPError } from "./error"
import { state } from "./state"

const readGithubToken = () => fs.readFile(PATHS.GITHUB_TOKEN_PATH, "utf8")

const writeGithubToken = (token: string) =>
  fs.writeFile(PATHS.GITHUB_TOKEN_PATH, token)

const clearGithubToken = async () => {
  state.githubToken = undefined
  try {
    await fs.unlink(PATHS.GITHUB_TOKEN_PATH)
  } catch {
    // Ignore if file doesn't exist
  }
}

export const setupCopilotToken = async () => {
  const { token, refresh_in } = await getCopilotToken()
  state.copilotToken = token

  // Display the Copilot token to the screen
  consola.debug("GitHub Copilot Token fetched successfully!")
  if (state.showToken) {
    consola.info("Copilot token:", token)
  }

  const refreshInterval = (refresh_in - 60) * 1000
  setInterval(async () => {
    consola.debug("Refreshing Copilot token")
    try {
      const { token } = await getCopilotToken()
      state.copilotToken = token
      consola.debug("Copilot token refreshed")
      if (state.showToken) {
        consola.info("Refreshed Copilot token:", token)
      }
    } catch (error) {
      consola.error("Failed to refresh Copilot token:", error)
      throw error
    }
  }, refreshInterval)
}

interface SetupGitHubTokenOptions {
  force?: boolean
}

export async function setupGitHubToken(
  options?: SetupGitHubTokenOptions,
): Promise<void> {
  try {
    const githubToken = await readGithubToken()
    let needsReAuth = false

    if (githubToken && !options?.force) {
      state.githubToken = githubToken
      if (state.showToken) {
        consola.info("GitHub token:", githubToken)
      }

      // PR #202: Auto re-authenticate on 401 (@xuangong)
      // If the stored token is invalid, clear it and fall through to re-auth
      try {
        await logUser()
        return // Token is valid, we're done
      } catch (error) {
        if (error instanceof HTTPError && error.response.status === 401) {
          consola.warn("Stored GitHub token is invalid, re-authenticating...")
          await clearGithubToken()
          needsReAuth = true
        } else {
          throw error
        }
      }
    }

    if (!githubToken || options?.force || needsReAuth) {
      consola.info("Not logged in, getting new access token")
      const response = await getDeviceCode()
      consola.debug("Device code response:", response)

      consola.info(
        `Please enter the code "${response.user_code}" in ${response.verification_uri}`,
      )

      const newToken = await pollAccessToken(response)
      await writeGithubToken(newToken)
      // eslint-disable-next-line require-atomic-updates -- function is not called concurrently
      state.githubToken = newToken

      if (state.showToken) {
        consola.info("GitHub token:", newToken)
      }
      await logUser()
    }
  } catch (error) {
    if (error instanceof HTTPError) {
      consola.error("Failed to get GitHub token:", await error.response.json())
      throw error
    }

    consola.error("Failed to get GitHub token:", error)
    throw error
  }
}

async function logUser() {
  const user = await getGitHubUser()
  consola.info(`Logged in as ${user.login}`)
}

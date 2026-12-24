# Scend for Windows · Microsoft Store packaging

| Channel | How an update reaches users |
| --- | --- |
| [GitHub releases](https://github.com/singhh-piyush/scend/releases) | Desktop release downloads |
| [Microsoft Store](https://apps.microsoft.com/detail/9NS3MW6CHMXF) | A separate MSIX submission and Microsoft certification |

## Build and inspect the package

The [Microsoft Store workflow](../../.github/workflows/store.yml) builds and unpacks an x64 MSIX for each stable GitHub release. The tag must match the version in `package.json` and the commit must be on main. Manual runs build the package and, once submission is on, check the connection to Partner Center. They never submit. The unsigned package appears under **Actions → Microsoft Store → Artifacts**. The Store delivers updates to Store installations after certification.

## Optional submission setup

The desktop app ID and default package name are `app.scend.desktop`. Same-repository pull requests build with `CN=Scend Placeholder` and `Scend Placeholder` for validation only. Manual and release builds require the exact Scend publisher and display name from Partner Center in `MS_STORE_PUBLISHER` and `MS_STORE_DISPLAY_NAME`. Set `MS_STORE_IDENTITY` to the assigned package name (Package/Identity/Name) and `MS_STORE_APP_NAME` to the reserved app name (Package/Properties/DisplayName, default `Scend`). `MS_STORE_PRODUCT_ID` overrides the Scend product ID. To enable submission, follow [Microsoft's Partner Center setup](https://learn.microsoft.com/en-us/windows/apps/publish/msstore-dev-cli/github-actions). Restrict the `microsoft-store` GitHub environment to main and `v*` tags and store `AZURE_AD_TENANT_ID`, `SELLER_ID`, `AZURE_AD_APPLICATION_CLIENT_ID` and `AZURE_AD_APPLICATION_SECRET` as environment secrets. Only set the repository variable `MS_STORE_PUBLISH` to `true` after setup. Leaving it unset keeps submissions off. Pull requests never run the submission job.

With submission on, each stable release goes to certification by itself. If a submission is already open in Partner Center, the job stops without touching it. Finish or delete that one, then re-run the job. The Store listing, including **What's new**, stays as it was in the last submission.

The x64 MSIX contains Scend, the bundled [Cua Driver](../../docs/cua-driver.md) and an optional [Xbox Game Bar widget](https://learn.microsoft.com/en-us/xbox/game-bar/guide/pkg-manifest) for Windows desktop. Its Show and Stop arguments are fixed in the manifest. The widget opens or stops Scend. Desktop input still goes through Cua Driver. Opening the desktop app honors the automatic listening preference.

Use PowerShell 7 on Windows x64 with Visual Studio 2022 C++ and UWP tools and Windows SDK 10.0.26100.0. Run `npm ci` in the project root. The build downloads the [Game Bar SDK](https://www.nuget.org/packages/Microsoft.Gaming.XboxGameBar/7.3.2607010) from NuGet and verifies its checksum.

Supply the three product identity fields from Partner Center and a new output directory outside the repository.

```powershell
./packaging/store/Build.ps1 -Identity $packageName -Publisher $publisherCN -DisplayName $publisherDisplayName -OutputDirectory $newBuildPath
```

The build checks the packaged source files and extracts the unsigned MSIX using MakeAppx. Microsoft signs the Store release. Increase the application version before subsequent releases.

Run `npm run check` and `npm run smoke`. On a signed installation, choose **Skip for now** and type `label Hello`. Test **Win+G → Widgets → Scend** with the desktop app closed and running. Check Show, Stop, closing and reopening the widget, and the update and privacy links in the tray. Confirm that Show reuses the running instance.

See [Microsoft's distribution guide](https://learn.microsoft.com/en-us/xbox/game-bar/guide/distribution) for Store submission and Game Bar discovery.

param(
  [Parameter(Mandatory=$true)][string]$SiteUrl,
  [string]$ListName = "Colectas Andreani"
)

# Requiere: Install-Module PnP.PowerShell -Scope CurrentUser
Connect-PnPOnline -Url $SiteUrl -Interactive
$list = Get-PnPList -Identity $ListName -ErrorAction SilentlyContinue
if (-not $list) {
  New-PnPList -Title $ListName -Template GenericList -OnQuickLaunch
}

$fields = @(
  @{Name="CollectionUid"; Type="Text"}, @{Name="LocalNumber"; Type="Text"},
  @{Name="Status"; Type="Text"}, @{Name="StartTime"; Type="DateTime"},
  @{Name="EndTime"; Type="DateTime"}, @{Name="Route"; Type="Text"},
  @{Name="Carrier"; Type="Text"}, @{Name="Driver"; Type="Text"},
  @{Name="Plate"; Type="Text"}, @{Name="Operator"; Type="Text"},
  @{Name="Collaborator"; Type="Text"}, @{Name="CollaboratorEmail"; Type="Text"},
  @{Name="DeviceId"; Type="Text"}, @{Name="PackageCount"; Type="Number"},
  @{Name="TrackingsJson"; Type="Note"}, @{Name="UpdatedAt"; Type="DateTime"},
  @{Name="ReceiptUrl"; Type="Text"}
)

foreach ($field in $fields) {
  if (-not (Get-PnPField -List $ListName -Identity $field.Name -ErrorAction SilentlyContinue)) {
    Add-PnPField -List $ListName -DisplayName $field.Name -InternalName $field.Name -Type $field.Type -AddToDefaultView
  }
}
Write-Host "Lista '$ListName' lista en $SiteUrl" -ForegroundColor Green

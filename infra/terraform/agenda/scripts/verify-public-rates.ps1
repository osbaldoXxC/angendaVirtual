# Public AWS price list only. No billing, infrastructure operations or local writes.
$ErrorActionPreference = 'Stop'
$catalog = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../continuity/catalog.json') | ConvertFrom-Json
if ($catalog.region -ne 'us-east-1') { throw 'Región distinta del escenario I01' }
$entries = @($catalog.prices.PSObject.Properties)
if ($entries.Count -ne 6) { throw 'Catálogo de continuidad incompleto' }
foreach ($entry in $entries) {
    $price = $entry.Value
    if ($price.sku -cnotmatch '^[A-Z0-9]{16}$' -or $price.service -notin @('AmazonEC2','AmazonRDS','AmazonVPC')) {
        throw 'SKU o servicio fuera de alcance'
    }
    $json = & aws pricing get-products --region us-east-1 --service-code $price.service --filters 'Type=TERM_MATCH,Field=regionCode,Value=us-east-1' "Type=TERM_MATCH,Field=sku,Value=$($price.sku)" --output json --no-cli-pager 2>$null
    if ($LASTEXITCODE -ne 0) { throw "No se pudo consultar el precio público de $($entry.Name)" }
    $items = @(($json | ConvertFrom-Json).PriceList)
    if ($items.Count -ne 1) { throw "Se esperaba un solo producto para $($entry.Name)" }
    $product = $items[0] | ConvertFrom-Json
    $dimensions = @($product.terms.OnDemand.PSObject.Properties.Value.priceDimensions.PSObject.Properties.Value)
    if ($product.product.sku -cne $price.sku -or $product.product.attributes.regionCode -ne $catalog.region -or
        $dimensions.Count -ne 1 -or $dimensions[0].unit -cne $price.unit -or !$dimensions[0].pricePerUnit.USD -or
        [decimal]$dimensions[0].pricePerUnit.USD -ne [decimal]$price.usd) {
        throw "Tarifa no verificada para $($entry.Name). Revisar el catálogo y repetir el plan."
    }
    Write-Output "T029_PRICE_MATCH item=$($entry.Name) sku=$($price.sku) unit=$($price.unit)"
}
Write-Output "T029_PRICING_PASS region=us-east-1 prices=$($entries.Count)"

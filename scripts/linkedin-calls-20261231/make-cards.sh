#!/usr/bin/env bash
# Builds the two FRA cards (Gerhard's image rule, 31 Dec 2026): organiser logo from the organiser's own site, else a plain card.
set -u
cd "$(dirname "$0")"
mkdir -p out logos
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
fetch() { curl -sSL -m 40 -A "$UA" -o "logos/$1" -w "logo $1: HTTP %{http_code} %{content_type} %{size_download} bytes\n" "$2" || echo "logo $1: download failed"; }
fetch docubox.png 'https://submission.mydocubox.org/images/logo/dbox-logo-plain.png'
fetch expertise-france.jpg 'https://www.expertisefrance.fr/sites/expertise/files/2025-06/logo-expertise-france-fond-transparent270-haut.jpg'
logo() { python3 -c "from PIL import Image; Image.open('logos/$1').verify()" 2>/dev/null && echo "logos/$1" || echo ""; }
L1=$(logo docubox.png); L2=$(logo expertise-france.jpg)
echo "docubox logo used: ${L1:-none (plain card)}"; echo "expertise france logo used: ${L2:-none (plain card)}"
python3 card.py out/docubox-2026-2027-open-call.jpg "Open call · documentary funding" "Docubox " "2027" \
  "East Africa only · grants of \$8,000 to \$20,000" "Closes 5 Jan 2027, 11:59 PM EAT" "submission.mydocubox.org" \
  "DOCUBOX 2026/2027 OPEN CALL · EAST AFRICA" $L1
python3 card.py out/aep-culture-audiovisual-upskilling-grants.jpg "Grants for organisations · Africa + Europe" "AEP Culture " "training" \
  "EU-funded grants to train audiovisual talent" "Closes 8 Feb 2027, 09:00 SAST" "pops.expertisefrance.fr" \
  "AEP CULTURE · CAREER-READY UPSKILLING GRANTS" $L2
ls -la out

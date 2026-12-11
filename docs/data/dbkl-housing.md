# DBKL public housing catalogue

Atlas maps selected Program Perumahan Rakyat (PPR) developments listed by
Dewan Bandaraya Kuala Lumpur (DBKL). The source workbook was last modified
on 25 October 2018. The archive’s metadata was updated in 2021. The snapshot’s
`checkedAt` records when Atlas retrieved and validated the workbook. The rows
are categorized as `SEWA DAN JUAL` (rental and sale). Current vacancies,
individual unit rents and eligibility remain unverified. [DBKL catalogue and
workbook](https://archive.data.gov.my/data/ms_MY/dataset/ppr-pa-sewa-jual)

DBKL reported a monthly rent of RM124 for rental units at PPR Hiliran Ampang
on 4 December 2026. For the other developments, Atlas shows the published
RM124 monthly PPR scheme rate from the structure plan gazetted on 19 October
2023. The 2025 local plan identifies all four developments. [Hiliran Ampang
update](https://www.dbkl.gov.my/berita-acara/dbkl-peruntuk-rm42-juta-bagi-penyelenggaraan-ppr-hiliran-ampang-perkasa-kemudahan-dan-kesejahteraan-penduduk),
[Kuala Lumpur Structure Plan 2040, PDF page 113](https://ppkl.dbkl.gov.my/wp-content/uploads/2023/12/Pelan-Struktur-Kuala-Lumpur-2040-ENG.pdf#page=113),
[Kuala Lumpur Local Plan 2040, PDF page 169](https://ppkl.dbkl.gov.my/wp-content/uploads/2025/06/JILID-2_-STRATEGI-PERANCANGAN-DAN-CADANGAN-PELAKSANAAN.pdf#page=169)

## Attribution and pin locations

DBKL publishes the catalogue under Creative Commons Attribution (`cc-by`).
The snapshot uses the programme names from the workbook with normalized
capitalization. Atlas adds approximate development locations and separately
sourced programme rates. [Publisher’s licence metadata](https://archive.data.gov.my/data/api/3/action/package_show?id=ppr-pa-sewa-jual)

Development-scale pins reference mapped sites from © OpenStreetMap
contributors, available under the Open Database License. They represent the
development as a whole. [OpenStreetMap attribution and licence](https://www.openstreetmap.org/copyright)

| Development | Coordinates (latitude, longitude) | Mapped site |
| --- | --- | --- |
| PPR Hiliran Ampang | 3.15175, 101.74646 | [OpenStreetMap relation 18179706](https://www.openstreetmap.org/relation/18179706) |
| PPR Desa Tun Razak | 3.07872, 101.71618 | [OpenStreetMap way 826193661](https://www.openstreetmap.org/way/826193661) |
| PPR Taman Mulia | 3.09041, 101.71387 | [OpenStreetMap way 652168040](https://www.openstreetmap.org/way/652168040) |
| PPR Seri Cempaka | 3.10030, 101.67400 | [OpenStreetMap way 472133153](https://www.openstreetmap.org/way/472133153) |

## Refresh

```sh
python3 scripts/rental-sources/dbkl.py --output atlas/data/rental-sources.json
python3 -B -m unittest discover -s scripts/rental-sources -p test_dbkl.py
```

The importer checks the first worksheet for the catalogue headers and each
reviewed development’s rental category before replacing the
[generated snapshot](../../atlas/data/rental-sources.json). Adding a
development requires verifying its location and the applicable rate source.

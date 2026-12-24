import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  auditBarcodeList,
  auditGenomicsAccessionsInText,
  checkSeqspec,
  expandAccessionRange,
  extractGenomicsAccessions,
  hammingDistance,
  parseBarcodeList,
  parseSeqspecText,
  parseSequencingFileUrl,
  qcbcAmbiguousSubsequences,
  qcbcBaseContent,
  qcbcBarcodeSpaceVolume,
  qcbcHammingBound,
  qcbcHomopolymers,
  qcbcPairwiseDistance,
  qcbcPositionalContent,
  reverseComplementDna,
  validateGenomicsAccession,
} = require("../src/lib/forensics/genomics-qc.ts");

// ============================================================================
// 1. pachterlab/qcbc tests
// ============================================================================

test("qcbc: clean synthetic barcode set (CellHash-style d_min=6) produces zero diagnostics", () => {
  const cleanCellHash = [
    "AGGACCATCCAA\tDonor_A",
    "ACATGTTACCGT\tDonor_B",
    "AGCTTACTATCC\tDonor_C",
    "TCGATAATGCGA\tDonor_D",
    "GAGGCTGAGCTA\tDonor_E",
    "GTGTGACGTATT\tDonor_F",
    "ACTGTCTAACGG\tDonor_G",
    "TATCACATCGGT\tDonor_H",
  ].join("\n");

  const rep = auditBarcodeList(cleanCellHash);
  assert.equal(rep.entries.length, 8);
  assert.equal(rep.minLength, 12);
  assert.equal(rep.maxLength, 12);
  assert.equal(rep.subseqLength, 11);
  assert.equal(rep.ambiguousSubsequences.length, 0);
  assert.equal(rep.pairwiseDistance.minDistance, 6);
  assert.equal(rep.diagnostics.length, 0);
});

test("qcbc: catches MULTI-seq shared 7-mer subsequence collision (BC49/BC74 ACCAGCC)", () => {
  const multiseq = [
    "GGAGAAGA\tBC1",
    "CCACAATG\tBC2",
    "AACCAGCC\tBC49",
    "ACCAGCCG\tBC74",
  ].join("\n");

  const rep = auditBarcodeList(multiseq);
  assert.equal(rep.subseqLength, 7);
  assert.equal(rep.ambiguousSubsequences.length, 1);
  assert.equal(rep.ambiguousSubsequences[0].kmer, "ACCAGCC");
  assert.deepEqual(rep.ambiguousSubsequences[0].barcodes, ["BC49", "BC74"]);
  assert.ok(
    rep.diagnostics.some((d) => d.checkType === "qcbc_ambiguous_subsequence"),
    "Expected qcbc_ambiguous_subsequence diagnostic",
  );
});

test("qcbc: catches exact duplicate, d=1 collision, long homopolymer, non-DNA base, and Hamming-bound violation", () => {
  const broken = [
    "barcode\tname",
    "ACGTACGT\tBC1",
    "ACGTACGT\tBC2", // exact duplicate
    "ACGTACGA\tBC3", // d=1 from BC1/BC2
    "AAAAAACT\tBC4", // 6-bp homopolymer + extreme GC (12.5%)
    "ACGTACZQ\tBC5", // invalid nucleotides
  ].join("\n");

  const rep = auditBarcodeList(broken);
  const types = new Set(rep.diagnostics.map((d) => d.checkType));
  assert.ok(types.has("qcbc_duplicate_barcode"));
  assert.ok(types.has("qcbc_low_hamming_distance"));
  assert.ok(types.has("qcbc_homopolymer_run"));
  assert.ok(types.has("qcbc_extreme_gc_content"));
  assert.ok(types.has("qcbc_invalid_nucleotide"));
  assert.equal(rep.pairwiseDistance.minDistance, 0);
  assert.equal(rep.pairwiseDistance.unitDistancePairs.length, 2);

  // N=4, D=5 => Hamming bound = floor(256 / (1 + 12 + 54)) = 3, so 4 barcodes is impossible.
  const impossible = ["ACGT", "TGCA", "GCTA", "CATG"].join("\n");
  const impossibleRep = auditBarcodeList(impossible, { claimedMinHammingDistance: 5 });
  assert.ok(
    impossibleRep.diagnostics.some((d) => d.checkType === "qcbc_hamming_bound_exceeded"),
    "Expected qcbc_hamming_bound_exceeded for 4 barcodes of length 4 claiming D=5",
  );
});

test("qcbc: catches ClickTag-style constant flanking positions via positional entropy", () => {
  const clicktag = [
    "AGCAGTTACAG\tClickTag1",
    "CTTGTACCCAG\tClickTag2",
    "GAACCCGGCAG\tClickTag3",
    "TCGTAGATCAG\tClickTag4",
    "ACGCGGAACAG\tClickTag5",
    "CGCTATCCCAG\tClickTag6",
    "GTTGCATGCAG\tClickTag7",
    "TAAATCGTCAG\tClickTag8",
  ].join("\n");

  const rep = auditBarcodeList(clicktag);
  const posRows = qcbcPositionalContent(rep.entries);
  assert.equal(posRows[8].normalizedEntropy, 0);
  assert.equal(posRows[9].normalizedEntropy, 0);
  assert.equal(posRows[10].normalizedEntropy, 0);
  assert.ok(
    rep.diagnostics.some(
      (d) =>
        d.checkType === "qcbc_low_entropy_position" &&
        d.target === "positions[8, 9, 10]",
    ),
  );
});

test("qcbc: helper parity for reverseComplementDna, hammingDistance, hammingBound, and volume", () => {
  assert.equal(reverseComplementDna("ACGTNN"), "NNACGT");
  assert.equal(hammingDistance("ACGT", "AGGT"), 1);
  assert.equal(hammingDistance("ACG", "ACGT"), -1);
  // N=8, D=3 => t=1 => 4^8 / (1 + 8*3) = 65536 / 25 = 2621.44
  assert.ok(Math.abs(qcbcHammingBound(8, 3) - 65536 / 25) < 1e-9);
  const vol = qcbcBarcodeSpaceVolume(8, 3000, 3);
  assert.equal(vol.exceedsHammingBound, true);
  assert.equal(vol.totalSpace, 65536);

  const entries = parseBarcodeList("NameA\tAACCGTAG\nNameB\tCTACGGTT");
  assert.equal(entries[0].name, "NameA");
  assert.equal(entries[0].sequence, "AACCGTAG");
  const rcHits = qcbcAmbiguousSubsequences(entries, {
    subseqLength: 7,
    includeReverseComplement: true,
  });
  assert.ok(rcHits.hits.length >= 1);
  const content = qcbcBaseContent(entries);
  assert.equal(content[0].gcFraction, 0.5);
  const homo = qcbcHomopolymers(entries);
  assert.equal(homo[0].maxRunLength, 2);
  const pdist = qcbcPairwiseDistance(entries, { reverseComplement: true });
  assert.equal(pdist.minDistance, 6);
  assert.equal(pdist.minRcDistance, 0);
});

// ============================================================================
// 2. pachterlab/seqspec tests
// ============================================================================

const VALID_OVERLAP_YAML = `
seqspec_version: 0.4.0
assay_id: overlap-warning
name: Overlap Warning Fixture
doi: https://doi.org/10.0000/overlap-warning
date: 25 March 2026
description: Minimal valid fixture with overlapping read coverage.
modalities:
  - rna
lib_struct: ""
sequence_protocol:
  - protocol_id: illumina-protocol
    name: Illumina
    modality: rna
sequence_kit:
  - kit_id: test-sequencing-kit
    name: Illumina
    modality: rna
library_protocol:
  - protocol_id: test-library-protocol
    name: Test library protocol
    modality: rna
library_kit:
  - kit_id: test-library-kit
    name: Test library kit
    modality: rna
sequence_spec:
  - read_id: rna_R1
    name: Read 1
    modality: rna
    primer_id: primer_r1
    min_len: 8
    max_len: 8
    strand: pos
    files:
      - file_id: rna_R1.fastq
        filename: rna_R1.fastq
        filetype: fastq
        filesize: 0
        url: rna_R1.fastq
        urltype: local
        md5: "00000000000000000000000000000000"
  - read_id: rna_R2
    name: Read 2
    modality: rna
    primer_id: primer_r2
    min_len: 8
    max_len: 8
    strand: neg
    files:
      - file_id: rna_R2.fastq
        filename: rna_R2.fastq
        filetype: fastq
        filesize: 0
        url: rna_R2.fastq
        urltype: local
        md5: "11111111111111111111111111111111"
library_spec:
  - region_id: rna
    region_type: rna
    name: RNA
    sequence_type: joined
    sequence: AAAACCCCGGGGTTTT
    min_len: 16
    max_len: 16
    onlist: null
    regions:
      - region_id: primer_r1
        region_type: truseq_read1
        name: Primer R1
        sequence_type: fixed
        sequence: AAAA
        min_len: 4
        max_len: 4
        onlist: null
        regions: []
      - region_id: barcode
        region_type: barcode
        name: Barcode
        sequence_type: fixed
        sequence: CCCC
        min_len: 4
        max_len: 4
        onlist: null
        regions: []
      - region_id: umi
        region_type: umi
        name: UMI
        sequence_type: fixed
        sequence: GGGG
        min_len: 4
        max_len: 4
        onlist: null
        regions: []
      - region_id: primer_r2
        region_type: truseq_read2
        name: Primer R2
        sequence_type: fixed
        sequence: TTTT
        min_len: 4
        max_len: 4
        onlist: null
        regions: []
`;

test("seqspec: valid spec with overlapping R1/R2 emits 0 errors and exact overlap warning", () => {
  const report = checkSeqspec(VALID_OVERLAP_YAML);
  assert.equal(report.valid, true);
  assert.equal(report.errorCount, 0);
  assert.equal(report.warningCount, 1);
  assert.equal(report.diagnostics[0].checkType, "check_overlapping_read_regions");
  assert.match(report.diagnostics[0].message, /'barcode', 'umi'/);
  assert.match(report.diagnostics[0].message, /seqspec index --no-overlap/);
});

test("seqspec: non-overlapping paired reads pass with 0 errors and 0 warnings", () => {
  const spec = parseSeqspecText(VALID_OVERLAP_YAML);
  spec.sequence_spec[0].min_len = 4;
  spec.sequence_spec[0].max_len = 4;
  spec.sequence_spec[1].min_len = 4;
  spec.sequence_spec[1].max_len = 4;
  const report = checkSeqspec(spec);
  assert.equal(report.valid, true);
  assert.equal(report.errorCount, 0);
  assert.equal(report.warningCount, 0);
});

test("seqspec: catches broken read lengths, subregion mismatches, missing primer_id, bad random sequence, and empty local urls", () => {
  const broken = {
    seqspec_version: "0.4.0",
    assay_id: "broken-assay",
    name: "Broken",
    doi: "https://doi.org/10.0000/broken",
    date: "2026-03-25", // invalid date format (should be DD Month YYYY)
    description: "Intentionally broken assay spec",
    modalities: ["rna", "rna"], // duplicate modality
    lib_struct: "",
    library_protocol: "Custom",
    library_kit: "Custom",
    sequence_protocol: "Custom",
    sequence_kit: "Custom",
    sequence_spec: [
      {
        read_id: "r1",
        modality: "rna",
        primer_id: "primer_r1",
        min_len: 10,
        max_len: 30, // exceeds available library length (8)
        strand: "pos",
        files: [
          {
            file_id: "f1",
            filename: "r1.fastq.gz",
            filetype: "fastq",
            filesize: 0,
            url: "", // empty local url
            urltype: "local",
            md5: "badmd5",
          },
        ],
      },
      {
        read_id: "r1", // duplicate read_id
        modality: "atac", // modality not in spec.modalities
        primer_id: "missing_primer", // missing primer
        min_len: 8,
        max_len: 8,
        strand: "pos",
        files: [], // mismatched file count
      },
    ],
    library_spec: [
      {
        region_id: "rna",
        region_type: "rna",
        sequence_type: "joined",
        sequence: "AAAAACGT", // mismatches child concat AAAANNNN
        min_len: 20, // mismatches child sum 12
        max_len: 20,
        regions: [
          {
            region_id: "primer_r1",
            region_type: "truseq_read1",
            sequence_type: "fixed",
            sequence: "AAAA",
            min_len: 4,
            max_len: 4,
            regions: [],
          },
          {
            region_id: "umi",
            region_type: "umi",
            sequence_type: "random",
            sequence: "NNNN", // should be all X's for random
            min_len: 4,
            max_len: 4,
            regions: [],
          },
          {
            region_id: "bc",
            region_type: "barcode",
            sequence_type: "onlist",
            sequence: "NNNN",
            min_len: 4,
            max_len: 4,
            onlist: null, // missing onlist object
            regions: [],
          },
        ],
      },
    ],
  };

  const report = checkSeqspec(broken);
  assert.equal(report.valid, false);
  const types = new Set(report.diagnostics.map((d) => d.checkType));
  for (const expected of [
    "check_schema",
    "check_unique_modalities",
    "check_read_files_exist",
    "check_unique_read_ids",
    "check_read_modalities",
    "check_primer_ids_in_region_ids",
    "check_sequence_types",
    "check_read_file_count",
    "check_region_against_subregion_length",
    "check_region_against_subregion_sequence",
    "check_read_length_against_library",
  ]) {
    assert.ok(types.has(expected), `Expected seqspec diagnostic ${expected}`);
  }

  // Structural filter strips structural checks, leaving schema/file checks
  const nonStruct = checkSeqspec(broken, { filter: "structural" });
  assert.ok(nonStruct.diagnostics.every((d) => d.checkType === "check_schema" || d.checkType === "check_read_files_exist"));
});

// ============================================================================
// 3. pachterlab/ffq tests
// ============================================================================

test("ffq: validateGenomicsAccession matches upstream ffq test_validate_accessions + ENCODE/BioSample/BioProject", () => {
  assert.deepEqual(
    [
      validateGenomicsAccession("SRR244234"),
      validateGenomicsAccession("SRT44322"),
      validateGenomicsAccession("10.1016/j.cell.2018.06.052"),
      validateGenomicsAccession("ASA10.1016/j.cell.2018.06.052"),
      validateGenomicsAccession("GSM12345"),
      validateGenomicsAccession("GSE567890"),
      validateGenomicsAccession("ENCSR998WNE"),
      validateGenomicsAccession("SAMN12345678"),
      validateGenomicsAccession("PRJNA123456"),
      validateGenomicsAccession("GSE000000"),
    ].map((x) => ({ accession: x.accession, prefix: x.prefix, valid: x.valid })),
    [
      { accession: "SRR244234", prefix: "SRR", valid: true },
      { accession: "SRT44322", prefix: "UNKNOWN", valid: false },
      { accession: "10.1016/J.CELL.2018.06.052", prefix: "DOI", valid: true },
      { accession: "ASA10.1016/J.CELL.2018.06.052", prefix: "UNKNOWN", valid: false },
      { accession: "GSM12345", prefix: "GSM", valid: true },
      { accession: "GSE567890", prefix: "GSE", valid: true },
      { accession: "ENCSR998WNE", prefix: "ENCSR", valid: true },
      { accession: "SAMN12345678", prefix: "SAMN", valid: true },
      { accession: "PRJNA123456", prefix: "PRJNA", valid: true },
      { accession: "GSE000000", prefix: "GSE", valid: false },
    ],
  );
  assert.equal(
    validateGenomicsAccession("ENCSR998WNE").metadataUrl,
    "https://www.encodeproject.org/ENCSR998WNE/?format=json",
  );
});

test("ffq: expandAccessionRange preserves zero-padding and flags inverted or mixed-prefix ranges", () => {
  const padded = expandAccessionRange("SRR001-SRR004");
  assert.equal(padded.valid, true);
  assert.deepEqual(padded.accessions, ["SRR001", "SRR002", "SRR003", "SRR004"]);

  const inverted = expandAccessionRange("SRR4340045-SRR4340020");
  assert.equal(inverted.valid, false);
  assert.equal(inverted.inverted, true);

  const mixed = expandAccessionRange("SRR100001-ERR100005");
  assert.equal(mixed.valid, false);
  assert.equal(mixed.prefixMismatch, true);
});

test("ffq: parseSequencingFileUrl classifies FASTQ read pairs, index reads, BAM, and SRA links", () => {
  assert.deepEqual(
    parseSequencingFileUrl("ftp://ftp.sra.ebi.ac.uk/vol1/fastq/SRR683/004/SRR6835844/SRR6835844_1.fastq.gz"),
    {
      url: "ftp://ftp.sra.ebi.ac.uk/vol1/fastq/SRR683/004/SRR6835844/SRR6835844_1.fastq.gz",
      filetype: "fastq",
      filenumber: 1,
    },
  );
  assert.equal(parseSequencingFileUrl("https://cdn.example/sample_R2.fastq.gz").filenumber, 2);
  assert.equal(parseSequencingFileUrl("https://cdn.example/sample_I1.fastq.gz").filenumber, 3);
  assert.equal(parseSequencingFileUrl("https://cdn.example/aligned.bam").filetype, "bam");
  assert.equal(parseSequencingFileUrl("https://sra-download/SRR6835844").filetype, "sra");
});

test("ffq: auditGenomicsAccessionsInText extracts valid IDs with 0 FPs on clean text and flags placeholders/malformed/inverted ranges", () => {
  const cleanPaper = `
    Data Availability: Single-cell RNA-seq raw reads are deposited in NCBI GEO under accession GSE179572
    (samples GSM5420751-GSM5420754), SRA BioProject PRJNA744512 (runs SRR15064100-SRR15064102),
    and ENCODE experiment ENCSR998WNE. ISO9001 and COVID19 cohort metadata are included.
  `;
  const cleanReport = auditGenomicsAccessionsInText(cleanPaper);
  assert.equal(cleanReport.diagnostics.length, 0);
  const extracted = new Set(extractGenomicsAccessions(cleanPaper).map((a) => a.accession));
  assert.ok(extracted.has("GSE179572"));
  assert.ok(extracted.has("PRJNA744512"));
  assert.ok(extracted.has("ENCSR998WNE"));
  assert.equal(cleanReport.ranges.length, 2);
  assert.equal(cleanReport.ranges[0].count, 4);

  const flawedPaper = `
    Data Availability: Sequencing data have been deposited in GEO under accession GSEXXXXX and
    SRA accession SRT44322 (runs SRR4340045-SRR4340020) and BioProject PRJNA000000.
  `;
  const flawedReport = auditGenomicsAccessionsInText(flawedPaper);
  const diagTypes = new Set(flawedReport.diagnostics.map((d) => d.checkType));
  assert.ok(diagTypes.has("ffq_placeholder_accession"));
  assert.ok(diagTypes.has("ffq_malformed_accession"));
  assert.ok(diagTypes.has("ffq_invalid_accession_range"));
});

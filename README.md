# Walrus SDK Test Project

A comprehensive demonstration project for the [Mysten Walrus SDK](https://github.com/MystenLabs/walrus), showcasing decentralized blob storage operations on the Walrus testnet. This project provides practical examples of uploading, downloading, managing, and querying blobs using the Walrus decentralized storage network.

## Table of Contents

- [Features](#features)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [Walrus SDK API Reference](#walrus-sdk-api-reference)
  - [Client Setup](#client-setup)
  - [High-Level File API](#high-level-file-api-recommended)
  - [Direct Blob API](#direct-blob-api-lower-level)
  - [Blob Management](#blob-management)
  - [Blob Attributes](#blob-attributes-metadata)
  - [Storage Cost Calculation](#storage-cost-calculation)
  - [System Information](#system-information)
- [Project Structure](#project-structure)
- [Examples Demonstrated](#examples-demonstrated)
- [Error Handling](#error-handling)
- [License](#license)

## Features

This project demonstrates all major capabilities of the Walrus SDK:

- **High-Level File API**: Upload and download multiple files with metadata (quilts)
- **Direct Blob Operations**: Single blob upload/download (lower-level API)
- **Blob Management**: Delete, extend storage duration, check status
- **Metadata**: Add custom attributes/tags to blobs
- **Cost Calculation**: Preview storage costs before uploading
- **System Information**: Query Walrus network state and capacity
- **Error Handling**: Proper retry logic for transient network errors

## Prerequisites

- **Node.js** v18 or higher
- **npm** or **yarn**
- **Sui Testnet Account** with testnet SUI tokens
- **Sui Private Key** in the format `suiprivkey1...`

## Installation

```bash
# Clone or download the repository
git clone <your-repo-url>
cd walrus-sdk-test

# Install dependencies
npm install
```

## Configuration

Create a `.env` file in the root directory:

```env
PRIVATE_KEY='suiprivkey1...'
```

**Important**: Your private key must be a valid Sui Ed25519 keypair private key. You can obtain testnet SUI tokens from the [Sui Testnet Faucet](https://faucet.testnet.sui.io/).

## Usage

### Build and Run

```bash
# Compile TypeScript and run the application
npm run build
```

This will:
1. Fetch Walrus system information
2. Upload project files (package.json, tsconfig.json, CLAUDE.md, .gitignore)
3. Download the files back for verification
4. Save upload metadata to `walrus-upload-info.json`
5. Save downloaded files to `walrus-downloads/` directory

### TypeScript Compilation Only

```bash
npx tsc
```

---

## Walrus SDK API Reference

### Client Setup

Initialize the Walrus client with a Sui client connection:

```typescript
import { getFullnodeUrl, SuiClient } from "@mysten/sui/client";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { WalrusClient } from "@mysten/walrus";

// Initialize Sui client
const suiClient = new SuiClient({
    url: getFullnodeUrl('testnet'),
});

// Initialize Walrus client
const walrusClient = new WalrusClient({
    network: 'testnet',
    suiClient,
});

// Create keypair for signing transactions
const keypair = Ed25519Keypair.fromSecretKey(process.env.PRIVATE_KEY);
```

**Networks**: `'testnet'` | `'mainnet'` (when available)

---

### High-Level File API (Recommended)

The File API is the **recommended approach** for most use cases. It supports multiple files, metadata, and works with both single blobs and quilts (collections of files).

#### Write Files

Upload multiple files with metadata to Walrus:

```typescript
import { WalrusFile } from "@mysten/walrus";

const file1 = WalrusFile.from({
    contents: new TextEncoder().encode('Hello from Walrus!'),
    identifier: 'greeting.txt',
    tags: {
        'content-type': 'text/plain',
        'description': 'A simple greeting file'
    },
});

const file2 = WalrusFile.from({
    contents: new TextEncoder().encode(JSON.stringify({ name: 'test' })),
    identifier: 'data.json',
    tags: {
        'content-type': 'application/json'
    },
});

const results = await walrusClient.writeFiles({
    files: [file1, file2],
    epochs: 5,              // Storage duration in epochs
    deletable: true,        // Allow deletion
    signer: keypair,
});

// Results contain: id (quilt ID), blobId, blobObject
results.forEach(result => {
    console.log(`Quilt ID: ${result.id}`);
    console.log(`Blob ID: ${result.blobId}`);
    console.log(`Object ID: ${result.blobObject.id.id}`);
});
```

**Parameters**:
- `files`: Array of `WalrusFile` objects
- `epochs`: Number of storage epochs (1 epoch ≈ 24 hours)
- `deletable`: Boolean flag for deletion capability
- `signer`: Keypair for transaction signing

**Returns**: Array of results with `id`, `blobId`, and `blobObject` properties

#### Read Files

Download files using quilt IDs or blob IDs:

```typescript
const files = await walrusClient.getFiles({ ids: ['quilt-id-1', 'quilt-id-2'] });

for (const file of files) {
    const identifier = await file.getIdentifier();
    const tags = await file.getTags();

    // Get contents in different formats
    const text = await file.text();        // As text
    const bytes = await file.bytes();      // As Uint8Array
    const json = await file.json();        // As parsed JSON

    console.log(`File: ${identifier}`);
    console.log(`Tags:`, tags);
    console.log(`Content:`, text);
}
```

**Methods on WalrusFile**:
- `getIdentifier()`: Get file name/identifier
- `getTags()`: Get metadata tags
- `text()`: Get content as string
- `bytes()`: Get content as Uint8Array
- `json()`: Get content as parsed JSON object

#### Explore Blob Files

Query files within a blob/quilt by identifier or tags:

```typescript
const blob = await walrusClient.getBlob({ blobId: 'blob-id' });

// Get all files in the blob
const allFiles = await blob.files();

// Filter by identifier
const specificFiles = await blob.files({
    identifiers: ['README.md', 'package.json']
});

// Filter by tags
const textFiles = await blob.files({
    tags: [{ 'content-type': 'text/plain' }]
});
```

---

### Direct Blob API (Lower-Level)

For single blob operations without metadata/quilt overhead.

#### Write Blob

```typescript
const content = new TextEncoder().encode('Raw blob data');

const { blobId, blobObject } = await walrusClient.writeBlob({
    blob: content,          // Uint8Array
    deletable: true,
    epochs: 3,
    signer: keypair,
});

console.log(`Blob ID: ${blobId}`);
console.log(`Object ID: ${blobObject.id.id}`);
console.log(`Size: ${blobObject.size} bytes`);
console.log(`Storage: ${blobObject.storage.start_epoch} - ${blobObject.storage.end_epoch}`);
```

**Parameters**:
- `blob`: Uint8Array of blob contents
- `deletable`: Boolean for deletion capability
- `epochs`: Storage duration
- `signer`: Transaction signer

**Returns**: `{ blobId, blobObject }`

#### Read Blob

```typescript
const data = await walrusClient.readBlob({ blobId: 'blob-id' });
const content = new TextDecoder().decode(data);
```

**Returns**: `Uint8Array` of blob contents

---

### Blob Management

#### Delete Blob

Delete a blob and reclaim storage resources:

```typescript
const { digest } = await walrusClient.executeDeleteBlobTransaction({
    blobObjectId: 'object-id',
    signer: keypair,
});

console.log(`Transaction: ${digest}`);
```

**Note**: Only works with blobs created with `deletable: true`

#### Extend Blob Storage

Extend the storage duration of an existing blob:

```typescript
const { digest } = await walrusClient.executeExtendBlobTransaction({
    blobObjectId: 'object-id',
    epochs: 2,              // Additional epochs to extend
    signer: keypair,
});
```

#### Get Blob Status

Check blob status from storage nodes:

```typescript
const status = await walrusClient.getVerifiedBlobStatus({
    blobId: 'blob-id'
});

console.log('Blob Status:', status);
```

---

### Blob Attributes (Metadata)

Store custom metadata on-chain for blobs.

#### Write Attributes

```typescript
const { digest } = await walrusClient.executeWriteBlobAttributesTransaction({
    blobObjectId: 'object-id',
    attributes: {
        'author': 'John Doe',
        'created-at': new Date().toISOString(),
        'content-type': 'application/json',
        'version': '1.0.0',
    },
    signer: keypair,
});
```

**Note**: Attributes are stored on-chain, separate from the blob content itself.

#### Read Attributes

```typescript
const attributes = await walrusClient.readBlobAttributes({
    blobObjectId: 'object-id'
});

if (attributes) {
    Object.entries(attributes).forEach(([key, value]) => {
        console.log(`${key}: ${value}`);
    });
}
```

**Returns**: `Record<string, string>` or `null`

---

### Storage Cost Calculation

Calculate costs before uploading:

```typescript
const sizeInBytes = 1024;
const epochs = 5;

const { storageCost, writeCost, totalCost } = await walrusClient.storageCost(
    sizeInBytes,
    epochs
);

console.log(`Storage Cost: ${storageCost} WAL`);
console.log(`Write Cost: ${writeCost} WAL`);
console.log(`Total Cost: ${totalCost} WAL`);
```

**Returns**: `{ storageCost, writeCost, totalCost }` in WAL tokens

---

### System Information

Query Walrus network state:

```typescript
const systemState = await walrusClient.systemState();

console.log(`Current Epoch: ${systemState.committee.epoch}`);
console.log(`Number of Shards: ${systemState.committee.n_shards}`);
console.log(`Total Capacity: ${systemState.total_capacity_size} bytes`);
console.log(`Used Capacity: ${systemState.used_capacity_size} bytes`);
console.log(`Storage Price: ${systemState.storage_price_per_unit_size} WAL`);
console.log(`Write Price: ${systemState.write_price_per_unit_size} WAL`);
console.log(`Committee Members: ${systemState.committee.members.length}`);
```

**Returns**: System state object with network information

---

## Error Handling

The Walrus SDK uses `RetryableWalrusClientError` for transient errors. Always implement retry logic:

```typescript
import { RetryableWalrusClientError } from "@mysten/walrus";

try {
    const data = await walrusClient.readBlob({ blobId });
} catch (error) {
    if (error instanceof RetryableWalrusClientError) {
        // Reset client and retry
        walrusClient.reset();
        const data = await walrusClient.readBlob({ blobId });
    } else {
        throw error;
    }
}
```

**Best Practice**: Always wrap Walrus operations in try-catch with retry logic.

---

## Project Structure

```
walrus-sdk-test/
├── src/
│   └── index.ts              # Main implementation with all examples
├── walrus-downloads/         # Downloaded files from Walrus
├── .env                      # Environment configuration (private key)
├── .gitignore               # Git ignore rules
├── CLAUDE.md                # Claude Code documentation
├── package.json             # NPM dependencies
├── tsconfig.json            # TypeScript configuration
├── walrus-upload-info.json  # Metadata from uploads
└── README.md                # This file
```

---

## Examples Demonstrated

The `src/index.ts` file includes complete examples of:

1. **writeMultipleFiles()** - High-level file upload with metadata
2. **readMultipleFiles()** - Batch file download
3. **exploreBlobFiles()** - Query files by identifier/tags
4. **uploadSingleBlob()** - Lower-level blob upload
5. **downloadBlob()** - Direct blob download
6. **deleteBlob()** - Remove blob and reclaim storage
7. **extendBlobStorage()** - Extend storage duration
8. **getBlobStatus()** - Check blob status
9. **writeBlobMetadata()** - Add custom attributes
10. **readBlobMetadata()** - Read custom attributes
11. **calculateStorageCost()** - Preview costs
12. **getSystemInfo()** - Query network state
13. **uploadProjectFiles()** - Real-world example: upload actual project files
14. **downloadProjectFiles()** - Download and verify uploaded files

---

## Key Concepts

### Blobs vs Quilts

- **Blob**: A single piece of data stored on Walrus
- **Quilt**: A collection of files with metadata, stored together
- The File API (`writeFiles()`) creates quilts automatically
- The Blob API (`writeBlob()`) creates single blobs

### Epochs

An epoch is Walrus's unit of time (approximately 24 hours). When uploading:
- Specify how many epochs to store the blob
- Storage costs are calculated per epoch
- You can extend storage later with `executeExtendBlobTransaction()`

### Blob IDs vs Object IDs

- **Blob ID**: Content-addressable identifier for the blob data
- **Object ID**: Sui blockchain object ID for the blob metadata
- Use Blob ID for reading content
- Use Object ID for management operations (delete, extend, attributes)

### Deletable Flag

- Blobs created with `deletable: true` can be deleted later
- Deleting returns the storage resource to the owner
- Non-deletable blobs remain until their epochs expire

---

## TypeScript Configuration

- **Module System**: ESM (`"type": "module"` in package.json)
- **Target**: esnext
- **Strict Mode**: Enabled with additional checks
- **Source Maps**: Generated for debugging

---

## Resources

- [Walrus Documentation](https://docs.walrus.sui.io/)
- [Walrus SDK Repository](https://github.com/MystenLabs/walrus)
- [Sui Documentation](https://docs.sui.io/)
- [Sui Testnet Faucet](https://faucet.testnet.sui.io/)

---

## License

ISC

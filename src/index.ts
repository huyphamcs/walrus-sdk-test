import { getFullnodeUrl, SuiClient } from "@mysten/sui/client";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { RetryableWalrusClientError, WalrusClient, WalrusFile } from "@mysten/walrus";
import fs, { writeFileSync } from 'fs';
import * as dotenv from 'dotenv';

dotenv.config();

const suiClient = new SuiClient({
    url: getFullnodeUrl('testnet'),
});

const walrusClient = new WalrusClient({
    network: 'testnet',
    suiClient,
});

const keypair = Ed25519Keypair.fromSecretKey(
    process.env.PRIVATE_KEY
);

// ============================================================================
// 1. HIGH-LEVEL FILE API (Recommended - supports both blobs and quilts)
// ============================================================================

/**
 * Write multiple files using the WalrusFile API (recommended approach)
 * Files are stored together in a quilt format with metadata
 */
async function writeMultipleFiles(): Promise<string[]> {
    console.log('\n📦 Writing multiple files with WalrusFile API...');

    const file1 = WalrusFile.from({
        contents: new TextEncoder().encode('Hello from Walrus SDK!'),
        identifier: 'greeting.txt',
        tags: {
            'content-type': 'text/plain',
            'description': 'A simple greeting file'
        },
    });

    const file2 = WalrusFile.from({
        contents: new TextEncoder().encode(JSON.stringify({ name: 'walrus-test', version: '1.0.0' })),
        identifier: 'metadata.json',
        tags: {
            'content-type': 'application/json'
        },
    });

    const file3 = WalrusFile.from({
        contents: new Uint8Array([1, 2, 3, 4, 5]),
        identifier: 'binary.dat',
    });

    const results = await walrusClient.writeFiles({
        files: [file1, file2, file3],
        epochs: 5,
        deletable: true,
        signer: keypair,
    });

    console.log(`✅ Uploaded ${results.length} files`);
    results.forEach((result, i) => {
        console.log(`  File ${i + 1}: ID=${result.id}, BlobID=${result.blobId}, ObjectID=${result.blobObject.id.id}`);
    });

    return results.map(r => r.id);
}

/**
 * Read files using the WalrusFile API (works with both blob IDs and quilt IDs)
 * Batch reading is more efficient when loading multiple files
 */
async function readMultipleFiles(fileIds: string[]): Promise<void> {
    console.log('\n📖 Reading files with WalrusFile API...');

    try {
        const files = await walrusClient.getFiles({ ids: fileIds });

        for (const file of files) {
            const identifier = await file.getIdentifier();
            const tags = await file.getTags();

            console.log(`\n📄 File: ${identifier || 'unknown'}`);
            console.log(`  Tags:`, tags);

            // Get contents as text (use .bytes() for binary, .json() for JSON)
            const text = await file.text();
            console.log(`  Content: ${text.substring(0, 100)}${text.length > 100 ? '...' : ''}`);
        }
    } catch (error) {
        if (error instanceof RetryableWalrusClientError) {
            console.warn('⚠️ Retryable error. Resetting client and retrying...');
            walrusClient.reset();
            return readMultipleFiles(fileIds);
        }
        throw error;
    }
}

/**
 * Get a WalrusBlob and explore files within a quilt
 */
async function exploreBlobFiles(blobId: string): Promise<void> {
    console.log('\n🔍 Exploring blob files...');

    const blob = await walrusClient.getBlob({ blobId });

    // Get all files in the quilt
    const allFiles = await blob.files();
    console.log(`Found ${allFiles.length} files in blob`);

    // Get files by identifier
    const readmeFiles = await blob.files({ identifiers: ['README.md', 'greeting.txt'] });
    console.log(`Found ${readmeFiles.length} files matching identifiers`);

    // Get files by tag
    const textFiles = await blob.files({ tags: [{ 'content-type': 'text/plain' }] });
    console.log(`Found ${textFiles.length} text files`);
}

// ============================================================================
// 2. DIRECT BLOB API (Lower-level, for single blobs)
// ============================================================================

/**
 * Upload a file as a single blob (lower-level API)
 */
async function uploadSingleBlob(path: string): Promise<{ blobId: string; objectId: string }> {
    console.log('\n⬆️ Uploading single blob...');

    const content = fs.readFileSync(path, 'utf-8');
    const fileBytes = new TextEncoder().encode(content);

    const { blobId, blobObject } = await walrusClient.writeBlob({
        blob: fileBytes,
        deletable: true,
        epochs: 3,
        signer: keypair,
    });

    console.log(`✅ Uploaded blob`);
    console.log(`  Blob ID: ${blobId}`);
    console.log(`  Object ID: ${blobObject.id.id}`);
    console.log(`  Size: ${blobObject.size} bytes`);
    console.log(`  Storage: Epochs ${blobObject.storage.start_epoch}-${blobObject.storage.end_epoch}`);

    return { blobId, objectId: blobObject.id.id };
}

/**
 * Download a blob by its ID
 */
async function downloadBlob(blobId: string, outputPath: string): Promise<void> {
    console.log(`\n⬇️ Downloading blob ${blobId}...`);

    try {
        const data = await walrusClient.readBlob({ blobId });
        const content = new TextDecoder().decode(data);
        writeFileSync(outputPath, content, 'utf-8');
        console.log(`✅ Downloaded and saved to ${outputPath}`);
    } catch (error) {
        if (error instanceof RetryableWalrusClientError) {
            console.warn('⚠️ Retryable error. Resetting client and retrying...');
            walrusClient.reset();
            return downloadBlob(blobId, outputPath);
        }
        throw error;
    }
}

// ============================================================================
// 3. BLOB MANAGEMENT
// ============================================================================

/**
 * Delete a blob and return the storage resource
 */
async function deleteBlob(blobObjectId: string): Promise<void> {
    console.log(`\n🗑️ Deleting blob ${blobObjectId}...`);

    try {
        const { digest } = await walrusClient.executeDeleteBlobTransaction({
            blobObjectId,
            signer: keypair,
        });
        console.log(`✅ Blob deleted. Transaction: ${digest}`);
    } catch (error) {
        if (error instanceof RetryableWalrusClientError) {
            walrusClient.reset();
            console.warn('⚠️ Retrying after client reset...');
            const { digest } = await walrusClient.executeDeleteBlobTransaction({
                blobObjectId,
                signer: keypair,
            });
            console.log(`✅ Blob deleted after retry. Transaction: ${digest}`);
        } else {
            console.error('❌ Failed to delete blob:', error);
            throw error;
        }
    }
}

/**
 * Extend blob storage duration
 */
async function extendBlobStorage(blobObjectId: string, additionalEpochs: number): Promise<void> {
    console.log(`\n⏰ Extending blob storage by ${additionalEpochs} epochs...`);

    try {
        const { digest } = await walrusClient.executeExtendBlobTransaction({
            blobObjectId,
            epochs: additionalEpochs,
            signer: keypair,
        });
        console.log(`✅ Storage extended. Transaction: ${digest}`);
    } catch (error) {
        if (error instanceof RetryableWalrusClientError) {
            walrusClient.reset();
            return extendBlobStorage(blobObjectId, additionalEpochs);
        }
        throw error;
    }
}

/**
 * Get blob status from storage nodes
 */
async function getBlobStatus(blobId: string): Promise<void> {
    console.log(`\n📊 Checking blob status for ${blobId}...`);

    try {
        const status = await walrusClient.getVerifiedBlobStatus({ blobId });
        console.log('Blob Status:', status);
    } catch (error) {
        if (error instanceof RetryableWalrusClientError) {
            walrusClient.reset();
            return getBlobStatus(blobId);
        }
        throw error;
    }
}

// ============================================================================
// 4. BLOB ATTRIBUTES (Metadata)
// ============================================================================

/**
 * Write custom attributes/metadata to a blob
 */
async function writeBlobMetadata(blobObjectId: string): Promise<void> {
    console.log(`\n🏷️ Writing blob attributes...`);

    const { digest } = await walrusClient.executeWriteBlobAttributesTransaction({
        blobObjectId,
        attributes: {
            'author': 'Walrus SDK Test',
            'created-at': new Date().toISOString(),
            'content-type': 'application/json',
            'version': '1.0.0',
        },
        signer: keypair,
    });

    console.log(`✅ Attributes written. Transaction: ${digest}`);
}

/**
 * Read custom attributes from a blob
 */
async function readBlobMetadata(blobObjectId: string): Promise<void> {
    console.log(`\n📋 Reading blob attributes...`);

    const attributes = await walrusClient.readBlobAttributes({ blobObjectId });

    if (attributes) {
        console.log('Blob Attributes:');
        Object.entries(attributes).forEach(([key, value]) => {
            console.log(`  ${key}: ${value}`);
        });
    } else {
        console.log('No attributes found for this blob');
    }
}

// ============================================================================
// 5. STORAGE COST CALCULATION
// ============================================================================

/**
 * Calculate storage costs before uploading
 */
async function calculateStorageCost(sizeInBytes: number, epochs: number): Promise<void> {
    console.log(`\n💰 Calculating storage cost...`);
    console.log(`  Size: ${sizeInBytes} bytes`);
    console.log(`  Duration: ${epochs} epochs`);

    const { storageCost, writeCost, totalCost } = await walrusClient.storageCost(sizeInBytes, epochs);

    console.log('\nCost Breakdown:');
    console.log(`  Storage Cost: ${storageCost} WAL`);
    console.log(`  Write Cost: ${writeCost} WAL`);
    console.log(`  Total Cost: ${totalCost} WAL`);
}

// ============================================================================
// 6. SYSTEM INFORMATION
// ============================================================================

/**
 * Get Walrus system state information
 */
async function getSystemInfo(): Promise<void> {
    console.log('\n🌐 Fetching Walrus system state...');

    const systemState = await walrusClient.systemState();

    console.log('\nSystem Information:');
    console.log(`  Current Epoch: ${systemState.committee.epoch}`);
    console.log(`  Number of Shards: ${systemState.committee.n_shards}`);
    console.log(`  Total Capacity: ${systemState.total_capacity_size} bytes`);
    console.log(`  Used Capacity: ${systemState.used_capacity_size} bytes`);
    console.log(`  Storage Price per Unit: ${systemState.storage_price_per_unit_size} WAL`);
    console.log(`  Write Price per Unit: ${systemState.write_price_per_unit_size} WAL`);
    console.log(`  Committee Members: ${systemState.committee.members.length}`);
}

// ============================================================================
// 7. PRACTICAL EXAMPLE: Upload Real Files from Codebase
// ============================================================================

/**
 * Upload actual project files from the codebase to Walrus
 */
async function uploadProjectFiles(): Promise<void> {
    console.log('\n📦 Uploading project files to Walrus...');

    // Read actual files from the codebase
    const packageJson = fs.readFileSync('./package.json', 'utf-8');
    const tsconfig = fs.readFileSync('./tsconfig.json', 'utf-8');
    const claudeMd = fs.readFileSync('./CLAUDE.md', 'utf-8');
    const gitignore = fs.readFileSync('./.gitignore', 'utf-8');

    // Create WalrusFile objects
    const files = [
        WalrusFile.from({
            contents: new TextEncoder().encode(packageJson),
            identifier: 'package.json',
            tags: {
                'content-type': 'application/json',
                'description': 'NPM package configuration',
                'project': 'walrus-sdk-test'
            },
        }),
        WalrusFile.from({
            contents: new TextEncoder().encode(tsconfig),
            identifier: 'tsconfig.json',
            tags: {
                'content-type': 'application/json',
                'description': 'TypeScript configuration',
                'project': 'walrus-sdk-test'
            },
        }),
        WalrusFile.from({
            contents: new TextEncoder().encode(claudeMd),
            identifier: 'CLAUDE.md',
            tags: {
                'content-type': 'text/markdown',
                'description': 'Claude Code documentation',
                'project': 'walrus-sdk-test'
            },
        }),
        WalrusFile.from({
            contents: new TextEncoder().encode(gitignore),
            identifier: '.gitignore',
            tags: {
                'content-type': 'text/plain',
                'description': 'Git ignore rules',
                'project': 'walrus-sdk-test'
            },
        }),
    ];

    // Calculate total size (from the raw file data)
    const fileSizes = [packageJson.length, tsconfig.length, claudeMd.length, gitignore.length];
    const totalSize = fileSizes.reduce((sum, size) => sum + size, 0);
    console.log(`\n📊 Upload Summary:`);
    console.log(`  Files: ${files.length}`);
    console.log(`  Total size: ${totalSize} bytes (${(totalSize / 1024).toFixed(2)} KB)`);

    // Calculate cost
    const { storageCost, writeCost, totalCost } = await walrusClient.storageCost(totalSize, 5);
    console.log(`\n💰 Storage Cost (5 epochs):`);
    console.log(`  Storage: ${storageCost} WAL`);
    console.log(`  Write: ${writeCost} WAL`);
    console.log(`  Total: ${totalCost} WAL`);

    // Upload files
    console.log(`\n⬆️ Uploading to Walrus...`);
    const results = await walrusClient.writeFiles({
        files,
        epochs: 5,
        deletable: true,
        signer: keypair,
    });

    console.log(`\n✅ Successfully uploaded ${results.length} files!`);
    console.log(`\n📋 Upload Results:`);

    const fileNames = ['package.json', 'tsconfig.json', 'CLAUDE.md', '.gitignore'];

    results.forEach((result, i) => {
        console.log(`\n  File ${i + 1}: ${fileNames[i]}`);
        console.log(`    Quilt ID: ${result.id}`);
        console.log(`    Blob ID: ${result.blobId}`);
        console.log(`    Object ID: ${result.blobObject.id.id}`);
        console.log(`    Size: ${result.blobObject.size} bytes`);
        console.log(`    Epochs: ${result.blobObject.storage.start_epoch} - ${result.blobObject.storage.end_epoch}`);
        console.log(`    Deletable: ${result.blobObject.deletable}`);
    });

    // Save blob info to a file for later reference
    const blobInfo = {
        uploadedAt: new Date().toISOString(),
        files: results.map((result, i) => ({
            filename: fileNames[i],
            quiltId: result.id,
            blobId: result.blobId,
            objectId: result.blobObject.id.id,
            size: result.blobObject.size,
            epochs: {
                start: result.blobObject.storage.start_epoch,
                end: result.blobObject.storage.end_epoch
            }
        }))
    };

    fs.writeFileSync('./walrus-upload-info.json', JSON.stringify(blobInfo, null, 2));
    console.log(`\n💾 Blob information saved to: walrus-upload-info.json`);

    return;
}

/**
 * Download previously uploaded project files from Walrus
 */
async function downloadProjectFiles(): Promise<void> {
    console.log('\n📥 Downloading project files from Walrus...');

    // Check if we have upload info
    if (!fs.existsSync('./walrus-upload-info.json')) {
        console.log('❌ No upload info found. Please run uploadProjectFiles() first.');
        return;
    }

    const uploadInfo = JSON.parse(fs.readFileSync('./walrus-upload-info.json', 'utf-8'));
    console.log(`\n📋 Found ${uploadInfo.files.length} files uploaded at ${uploadInfo.uploadedAt}`);

    // Create downloads directory
    const downloadDir = './walrus-downloads';
    if (!fs.existsSync(downloadDir)) {
        fs.mkdirSync(downloadDir);
    }

    // Get quilt IDs (not blob IDs - quilts contain multiple files)
    const quiltIds = uploadInfo.files.map((f: any) => f.quiltId);

    // Download files using the WalrusFile API (handles quilts properly)
    console.log(`\n⬇️ Downloading files from quilt...`);
    const files = await walrusClient.getFiles({ ids: quiltIds });

    console.log(`\n✅ Retrieved ${files.length} files from Walrus`);

    // Save each file
    for (const file of files) {
        const identifier = await file.getIdentifier();
        const tags = await file.getTags();
        const content = await file.text();

        const downloadPath = `${downloadDir}/${identifier}`;
        fs.writeFileSync(downloadPath, content, 'utf-8');

        console.log(`\n📄 File: ${identifier}`);
        console.log(`   Tags:`, tags);
        console.log(`   Size: ${content.length} bytes`);
        console.log(`   ✅ Saved to: ${downloadPath}`);
    }

    console.log(`\n✅ All files downloaded to ${downloadDir}/`);
}

// ============================================================================
// MAIN EXECUTION
// ============================================================================

async function main() {
    try {
        console.log('🚀 Walrus SDK - Upload Project Files Example\n');
        console.log('='.repeat(60));

        // 1. Get system information
        await getSystemInfo();

        // 2. Upload project files to Walrus (comment out if already uploaded)
        await uploadProjectFiles();

        // 3. Download the files back (to verify)
        await downloadProjectFiles();

        console.log('\n' + '='.repeat(60));
        console.log('✅ All operations completed successfully!');
        console.log('\n💡 Check walrus-downloads/ for the downloaded files');
        console.log('💡 Check walrus-upload-info.json for blob IDs and metadata');

    } catch (error) {
        console.error('\n❌ Error:', error);
        process.exit(1);
    }
}

async function demonstrateAllFeatures() {
    try {
        console.log('🚀 Walrus SDK Comprehensive Examples\n');
        console.log('='.repeat(60));

        // 1. System Information
        await getSystemInfo();

        // 2. Calculate storage cost
        await calculateStorageCost(1024, 5);

        // 3. Write multiple files (recommended approach)
        const fileIds = await writeMultipleFiles();

        // 4. Read multiple files
        if (fileIds.length > 0) {
            await readMultipleFiles(fileIds);
        }

        // 5. Upload a single blob (lower-level approach)
        // const { blobId, objectId } = await uploadSingleBlob('./package.json');

        // 6. Download a blob
        // await downloadBlob(blobId, './downloaded-package.json');

        // 7. Write and read blob attributes
        // await writeBlobMetadata(objectId);
        // await readBlobMetadata(objectId);

        // 8. Get blob status
        // await getBlobStatus(blobId);

        // 9. Extend blob storage
        // await extendBlobStorage(objectId, 2);

        // 10. Delete blob (cleanup)
        // await deleteBlob(objectId);

        console.log('\n' + '='.repeat(60));
        console.log('✅ All examples completed successfully!');

    } catch (error) {
        console.error('\n❌ Error:', error);
        process.exit(1);
    }
}

// Run the main example - uploads actual project files
main();

// To run all feature demonstrations instead, use:
// demonstrateAllFeatures();

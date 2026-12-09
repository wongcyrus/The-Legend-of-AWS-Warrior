// Native CDK resource definitions for WarriorStack (migrated from legacy SAM template.yaml).
import type { CfnDeletionPolicy } from 'aws-cdk-lib';

export interface WarriorResourceDefinition {
  Type: string;
  Properties: Record<string, unknown>;
  Condition?: string;
  DependsOn?: string | string[];
  DeletionPolicy?: CfnDeletionPolicy;
  UpdateReplacePolicy?: CfnDeletionPolicy;
  Metadata?: Record<string, unknown>;
}

export const WARRIOR_RESOURCES: Record<string, WarriorResourceDefinition> = {
  "VoicePracticeTable": {
    "Type": "AWS::DynamoDB::Table",
    "Condition": "VoicePracticeEnabled",
    "DeletionPolicy": "Retain",
    "UpdateReplacePolicy": "Retain",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Isolate oral attempts, approved question banks and unique completion from task marks.",
        "must": [
          "Enforce expiry in application code; TTL is delayed cleanup",
          "Never store raw API keys"
        ]
      }
    },
    "Properties": {
      "BillingMode": "PAY_PER_REQUEST",
      "AttributeDefinitions": [
        {
          "AttributeName": "PK",
          "AttributeType": "S"
        },
        {
          "AttributeName": "SK",
          "AttributeType": "S"
        }
      ],
      "KeySchema": [
        {
          "AttributeName": "PK",
          "KeyType": "HASH"
        },
        {
          "AttributeName": "SK",
          "KeyType": "RANGE"
        }
      ],
      "SSESpecification": {
        "SSEEnabled": true
      },
      "PointInTimeRecoverySpecification": {
        "PointInTimeRecoveryEnabled": true
      },
      "TimeToLiveSpecification": {
        "AttributeName": "expiresAt",
        "Enabled": true
      }
    }
  },
  "VoiceAudioBucket": {
    "Type": "AWS::S3::Bucket",
    "Condition": "VoicePracticeEnabled",
    "DeletionPolicy": "Retain",
    "UpdateReplacePolicy": "Retain",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Retired recording storage; preserve privacy and expire existing objects after removal of audio uploads.",
        "must": [
          "Private and TLS-only",
          "Expire recordings and transcripts after one day"
        ]
      }
    },
    "Properties": {
      "PublicAccessBlockConfiguration": {
        "BlockPublicAcls": true,
        "BlockPublicPolicy": true,
        "IgnorePublicAcls": true,
        "RestrictPublicBuckets": true
      },
      "BucketEncryption": {
        "ServerSideEncryptionConfiguration": [
          {
            "ServerSideEncryptionByDefault": {
              "SSEAlgorithm": "AES256"
            }
          }
        ]
      },
      "VersioningConfiguration": {
        "Status": "Enabled"
      },
      "LifecycleConfiguration": {
        "Rules": [
          {
            "Id": "ShortAudioRetention",
            "Status": "Enabled",
            "ExpirationInDays": 1,
            "NoncurrentVersionExpiration": {
              "NoncurrentDays": 1
            },
            "AbortIncompleteMultipartUpload": {
              "DaysAfterInitiation": 1
            }
          }
        ]
      }
    }
  },
  "VoiceAudioBucketPolicy": {
    "Type": "AWS::S3::BucketPolicy",
    "Condition": "VoicePracticeEnabled",
    "Properties": {
      "Bucket": {
        "Ref": "VoiceAudioBucket"
      },
      "PolicyDocument": {
        "Version": "2012-10-17",
        "Statement": [
          {
            "Effect": "Deny",
            "Principal": "*",
            "Action": "s3:*",
            "Resource": [
              {
                "Fn::GetAtt": [
                  "VoiceAudioBucket",
                  "Arn"
                ]
              },
              {
                "Fn::Sub": "${VoiceAudioBucket.Arn}/*"
              }
            ],
            "Condition": {
              "Bool": {
                "aws:SecureTransport": "false"
              }
            }
          }
        ]
      }
    }
  },
  "VoiceAgentRole": {
    "Type": "AWS::IAM::Role",
    "Condition": "VoicePracticeEnabled",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Bounded generation and grading only; no tools or access to student tables.",
        "must": [
          "Restrict inference to configured model",
          "Only same-account AgentCore may assume"
        ]
      }
    },
    "Properties": {
      "AssumeRolePolicyDocument": {
        "Version": "2012-10-17",
        "Statement": [
          {
            "Effect": "Allow",
            "Principal": {
              "Service": "bedrock-agentcore.amazonaws.com"
            },
            "Action": "sts:AssumeRole",
            "Condition": {
              "StringEquals": {
                "aws:SourceAccount": {
                  "Ref": "AWS::AccountId"
                }
              },
              "ArnLike": {
                "aws:SourceArn": {
                  "Fn::Sub": "arn:${AWS::Partition}:bedrock-agentcore:${AWS::Region}:${AWS::AccountId}:runtime/*"
                }
              }
            }
          }
        ]
      },
      "Policies": [
        {
          "PolicyName": "ModelAndCode",
          "PolicyDocument": {
            "Version": "2012-10-17",
            "Statement": [
              {
                "Effect": "Allow",
                "Action": "bedrock:InvokeModel",
                "Resource": [
                  {
                    "Fn::Sub": "arn:${AWS::Partition}:bedrock:${AWS::Region}::foundation-model/${VoiceModelId}"
                  },
                  {
                    "Fn::Sub": "arn:${AWS::Partition}:bedrock:*::foundation-model/amazon.nova-2-lite-v1:0"
                  },
                  {
                    "Fn::Sub": "arn:${AWS::Partition}:bedrock:${AWS::Region}:${AWS::AccountId}:inference-profile/${VoiceModelId}"
                  }
                ]
              },
              {
                "Effect": "Allow",
                "Action": [
                  "s3:GetObject",
                  "s3:GetObjectVersion"
                ],
                "Resource": {
                  "Fn::Sub": "arn:${AWS::Partition}:s3:::${VoiceAgentCodeBucket}/${VoiceAgentCodeKey}"
                }
              },
              {
                "Effect": "Allow",
                "Action": [
                  "logs:CreateLogGroup",
                  "logs:DescribeLogStreams",
                  "logs:CreateLogStream",
                  "logs:PutLogEvents"
                ],
                "Resource": {
                  "Fn::Sub": "arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/bedrock-agentcore/runtimes/*"
                }
              }
            ]
          }
        }
      ]
    }
  },
  "VoiceAgentRuntime": {
    "Type": "AWS::BedrockAgentCore::Runtime",
    "Condition": "VoicePracticeEnabled",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Custom bounded HTTP agent deployed via CloudFormation, not the CDK-based CLI.",
        "must": [
          "Authenticated IAM invocation from backend only",
          "No browser credentials or reward tools"
        ]
      }
    },
    "Properties": {
      "AgentRuntimeName": {
        "Fn::Join": [
          "_",
          {
            "Fn::Split": [
              "-",
              {
                "Fn::Sub": "${AWS::StackName}_voice"
              }
            ]
          }
        ]
      },
      "AgentRuntimeArtifact": {
        "CodeConfiguration": {
          "Code": {
            "S3": {
              "Bucket": {
                "Ref": "VoiceAgentCodeBucket"
              },
              "Prefix": {
                "Ref": "VoiceAgentCodeKey"
              }
            }
          },
          "Runtime": "NODE_22",
          "EntryPoint": [
            "server.js"
          ]
        }
      },
      "RoleArn": {
        "Fn::GetAtt": [
          "VoiceAgentRole",
          "Arn"
        ]
      },
      "NetworkConfiguration": {
        "NetworkMode": "PUBLIC"
      },
      "ProtocolConfiguration": "HTTP",
      "EnvironmentVariables": {
        "VOICE_MODEL_ID": {
          "Ref": "VoiceModelId"
        }
      }
    }
  },
  "VoiceAgentEndpoint": {
    "Type": "AWS::BedrockAgentCore::RuntimeEndpoint",
    "Condition": "VoicePracticeEnabled",
    "DependsOn": "VoiceAgentLogGroup",
    "Properties": {
      "AgentRuntimeId": {
        "Fn::GetAtt": [
          "VoiceAgentRuntime",
          "AgentRuntimeId"
        ]
      },
      "AgentRuntimeVersion": {
        "Fn::GetAtt": [
          "VoiceAgentRuntime",
          "AgentRuntimeVersion"
        ]
      },
      "Name": "live"
    }
  },
  "VoicePracticeFunction": {
    "Type": "AWS::Serverless::Function",
    "Condition": "VoicePracticeEnabled",
    "DependsOn": "VoiceAgentLogGroup",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Capability-scoped voice and authenticated game saves; async grading avoids API timeouts; checkpoint saves reuse retained player storage.",
        "must": [
          "Browser STT only with no recording or Transcribe access",
          "Server validates reading grades and rewards",
          "Do not alter AWS task marks or historical participation",
          "Atomic idempotent activity rewards and wallet casts with capacity 100",
          "Completion summaries use authenticated owner only and exclude speech and capabilities",
          "Game saves use conditional revisions and never grant MP or marks",
          "Mission completion is verified against read-only passed tests"
        ]
      }
    },
    "Properties": {
      "CodeUri": "./src/VoicePractice",
      "Handler": "index.handler",
      "Runtime": "nodejs22.x",
      "Timeout": 300,
      "MemorySize": 512,
      "ReservedConcurrentExecutions": 5,
      "EventInvokeConfig": {
        "MaximumEventAgeInSeconds": 300,
        "MaximumRetryAttempts": 1,
        "DestinationConfig": {
          "OnFailure": {
            "Type": "SQS",
            "Destination": {
              "Fn::GetAtt": [
                "VoiceFailureQueue",
                "Arn"
              ]
            }
          }
        }
      },
      "Environment": {
        "Variables": {
          "VOICE_TABLE": {
            "Ref": "VoicePracticeTable"
          },
          "VOICE_AGENT_RUNTIME_ARN": {
            "Fn::GetAtt": [
              "VoiceAgentRuntime",
              "AgentRuntimeArn"
            ]
          },
          "VOICE_AGENT_QUALIFIER": "live",
          "VOICE_MODEL_ID": {
            "Ref": "VoiceModelId"
          },
          "API_KEY_LOOKUP_TABLE": {
            "Ref": "ApiKeyLookupTable"
          },
          "PASSED_TEST_TABLE": {
            "Ref": "PassedTestTable"
          },
          "VOICE_WEB_ORIGIN": {
            "Fn::Sub": "https://${CloudFrontDistribution.DomainName}"
          }
        }
      },
      "Policies": [
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": [
                "dynamodb:GetItem",
                "dynamodb:PutItem",
                "dynamodb:UpdateItem",
                "dynamodb:DeleteItem",
                "dynamodb:Query"
              ],
              "Resource": {
                "Fn::GetAtt": [
                  "VoicePracticeTable",
                  "Arn"
                ]
              }
            },
            {
              "Effect": "Allow",
              "Action": "dynamodb:GetItem",
              "Resource": {
                "Fn::GetAtt": [
                  "ApiKeyLookupTable",
                  "Arn"
                ]
              }
            },
            {
              "Effect": "Allow",
              "Action": "dynamodb:Query",
              "Resource": {
                "Fn::GetAtt": [
                  "PassedTestTable",
                  "Arn"
                ]
              }
            },
            {
              "Effect": "Allow",
              "Action": "bedrock-agentcore:InvokeAgentRuntime",
              "Resource": [
                {
                  "Fn::GetAtt": [
                    "VoiceAgentRuntime",
                    "AgentRuntimeArn"
                  ]
                },
                {
                  "Fn::Sub": "${VoiceAgentRuntime.AgentRuntimeArn}/runtime-endpoint/live"
                }
              ]
            },
            {
              "Effect": "Allow",
              "Action": "lambda:InvokeFunction",
              "Resource": {
                "Fn::Sub": "arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:${AWS::StackName}-VoicePracticeFunction-*"
              }
            }
          ]
        }
      ],
      "Events": {
        "GameSaveGet": {
          "Type": "Api",
          "Properties": {
            "Path": "/game/save",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            }
          }
        },
        "GameSavePost": {
          "Type": "Api",
          "Properties": {
            "Path": "/game/save",
            "Method": "POST",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            }
          }
        },
        "DesktopWallet": {
          "Type": "Api",
          "Properties": {
            "Path": "/voice/wallet",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            }
          }
        },
        "DesktopCast": {
          "Type": "Api",
          "Properties": {
            "Path": "/voice/casts",
            "Method": "POST",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            }
          }
        },
        "DesktopCompletions": {
          "Type": "Api",
          "Properties": {
            "Path": "/voice/completions",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            }
          }
        },
        "CreateSession": {
          "Type": "Api",
          "Properties": {
            "Path": "/voice/sessions",
            "Method": "POST",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            }
          }
        },
        "DesktopSession": {
          "Type": "Api",
          "Properties": {
            "Path": "/voice/sessions/{id}",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            }
          }
        },
        "DesktopAction": {
          "Type": "Api",
          "Properties": {
            "Path": "/voice/sessions/{id}/{action}",
            "Method": "POST",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            }
          }
        },
        "MobileGet": {
          "Type": "Api",
          "Properties": {
            "Path": "/voice/mobile/{action}",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Auth": {
              "ApiKeyRequired": false
            }
          }
        },
        "MobilePost": {
          "Type": "Api",
          "Properties": {
            "Path": "/voice/mobile/{action}",
            "Method": "POST",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Auth": {
              "ApiKeyRequired": false
            }
          }
        }
      }
    }
  },
  "VoicePracticeLogGroup": {
    "Type": "AWS::Logs::LogGroup",
    "Condition": "VoicePracticeEnabled",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Use default CloudWatch encryption without a customer-key storage charge.",
        "must": [
          "Never intentionally log transcripts or credentials",
          "Keep bounded retention"
        ]
      }
    },
    "Properties": {
      "LogGroupName": {
        "Fn::Sub": "/aws/lambda/${VoicePracticeFunction}"
      },
      "RetentionInDays": 14
    }
  },
  "VoiceFailureQueue": {
    "Type": "AWS::SQS::Queue",
    "Condition": "VoicePracticeEnabled",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Retain exhausted asynchronous worker failures for operator diagnosis without automatic model loops.",
        "must": [
          "Worker events contain identifiers only",
          "Do not put recordings or transcripts on the queue"
        ]
      }
    },
    "Properties": {
      "SqsManagedSseEnabled": true,
      "MessageRetentionPeriod": 345600
    }
  },
  "VoiceAgentLogGroup": {
    "Type": "Custom::VoiceAgentLogSettings",
    "Condition": "VoicePracticeEnabled",
    "DependsOn": "VoiceLogConfiguratorLogGroup",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "AgentCore creates its default log group itself; configure it instead of racing creation.",
        "must": [
          "Use default CloudWatch encryption for both endpoint log groups",
          "Preserve logs on deletion"
        ]
      }
    },
    "Properties": {
      "ServiceToken": {
        "Fn::GetAtt": [
          "VoiceLogConfigurator",
          "Arn"
        ]
      },
      "LogGroupNames": [
        {
          "Fn::Sub": "/aws/bedrock-agentcore/runtimes/${VoiceAgentRuntime.AgentRuntimeId}-DEFAULT"
        },
        {
          "Fn::Sub": "/aws/bedrock-agentcore/runtimes/${VoiceAgentRuntime.AgentRuntimeId}-live"
        }
      ],
      "RetentionInDays": 14
    }
  },
  "VoiceLogConfiguratorRole": {
    "Type": "AWS::IAM::Role",
    "Condition": "VoicePracticeEnabled",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Configure only this runtime's service-created log groups.",
        "must": [
          "No log reading or deletion permissions",
          "No access to student data"
        ]
      }
    },
    "Properties": {
      "AssumeRolePolicyDocument": {
        "Version": "2012-10-17",
        "Statement": [
          {
            "Effect": "Allow",
            "Principal": {
              "Service": "lambda.amazonaws.com"
            },
            "Action": "sts:AssumeRole"
          }
        ]
      },
      "Policies": [
        {
          "PolicyName": "ConfigureRuntimeLogs",
          "PolicyDocument": {
            "Version": "2012-10-17",
            "Statement": [
              {
                "Effect": "Allow",
                "Action": [
                  "logs:CreateLogGroup",
                  "logs:DisassociateKmsKey",
                  "logs:PutRetentionPolicy"
                ],
                "Resource": {
                  "Fn::Sub": "arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/bedrock-agentcore/runtimes/${VoiceAgentRuntime.AgentRuntimeId}-*"
                }
              },
              {
                "Effect": "Allow",
                "Action": [
                  "logs:CreateLogGroup",
                  "logs:CreateLogStream",
                  "logs:PutLogEvents"
                ],
                "Resource": {
                  "Fn::Sub": "arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${AWS::StackName}-VoiceLogConfigurator-*"
                }
              }
            ]
          }
        }
      ]
    }
  },
  "VoiceLogConfigurator": {
    "Type": "AWS::Lambda::Function",
    "Condition": "VoicePracticeEnabled",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Idempotently apply default CloudWatch encryption and retention to AgentCore-owned log groups.",
        "must": [
          "Never delete logs",
          "Return CloudFormation response for every operation"
        ]
      }
    },
    "Properties": {
      "Runtime": "nodejs22.x",
      "Handler": "index.handler",
      "Role": {
        "Fn::GetAtt": [
          "VoiceLogConfiguratorRole",
          "Arn"
        ]
      },
      "Timeout": 60,
      "ReservedConcurrentExecutions": 1,
      "Code": {
        "ZipFile": "const {CloudWatchLogsClient, CreateLogGroupCommand, DisassociateKmsKeyCommand,\n  PutRetentionPolicyCommand} = require(\"@aws-sdk/client-cloudwatch-logs\");\nconst logs = new CloudWatchLogsClient({});\nexports.handler = async (event) => {\n  let Status = \"SUCCESS\";\n  let Reason = \"Runtime log settings applied.\";\n  const properties = event.ResourceProperties;\n  try {\n    if (event.RequestType !== \"Delete\") {\n      for (const logGroupName of properties.LogGroupNames) {\n        try {\n          await logs.send(new CreateLogGroupCommand({logGroupName}));\n        } catch (error) {\n          if (error.name !== \"ResourceAlreadyExistsException\") throw error;\n        }\n        await logs.send(new DisassociateKmsKeyCommand({logGroupName}));\n        await logs.send(new PutRetentionPolicyCommand({\n          logGroupName, retentionInDays: Number(properties.RetentionInDays)\n        }));\n      }\n    }\n  } catch (error) {\n    Status = \"FAILED\";\n    Reason = (\"Unable to configure runtime logs: \" + error.name + \": \" + error.message).slice(0, 1000);\n  }\n  const body = JSON.stringify({\n    Status, Reason, PhysicalResourceId: event.PhysicalResourceId || properties.LogGroupNames[0],\n    StackId: event.StackId, RequestId: event.RequestId,\n    LogicalResourceId: event.LogicalResourceId\n  });\n  const response = await fetch(event.ResponseURL, {\n    method: \"PUT\", headers: {\"content-type\": \"\"}, body\n  });\n  if (!response.ok) throw new Error(\"CloudFormation response failed\");\n};\n"
      }
    }
  },
  "VoiceLogConfiguratorLogGroup": {
    "Type": "AWS::Logs::LogGroup",
    "Condition": "VoicePracticeEnabled",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Use default CloudWatch encryption without a customer-key storage charge.",
        "must": [
          "Keep bounded retention"
        ]
      }
    },
    "Properties": {
      "LogGroupName": {
        "Fn::Sub": "/aws/lambda/${VoiceLogConfigurator}"
      },
      "RetentionInDays": 14
    }
  },
  "AwsAccountTable": {
    "Type": "AWS::DynamoDB::Table",
    "Properties": {
      "BillingMode": "PAY_PER_REQUEST",
      "AttributeDefinitions": [
        {
          "AttributeName": "User",
          "AttributeType": "S"
        },
        {
          "AttributeName": "AwsAccountNumber",
          "AttributeType": "S"
        }
      ],
      "KeySchema": [
        {
          "AttributeName": "User",
          "KeyType": "HASH"
        }
      ],
      "GlobalSecondaryIndexes": [
        {
          "IndexName": "AwsAccountNumberIndex",
          "KeySchema": [
            {
              "AttributeName": "AwsAccountNumber",
              "KeyType": "HASH"
            }
          ],
          "Projection": {
            "ProjectionType": "ALL"
          }
        }
      ]
    }
  },
  "InstructionCacheTable": {
    "Type": "AWS::DynamoDB::Table",
    "Properties": {
      "BillingMode": "PAY_PER_REQUEST",
      "AttributeDefinitions": [
        {
          "AttributeName": "Id",
          "AttributeType": "S"
        }
      ],
      "KeySchema": [
        {
          "AttributeName": "Id",
          "KeyType": "HASH"
        }
      ],
      "TimeToLiveSpecification": {
        "AttributeName": "TTL",
        "Enabled": true
      }
    }
  },
  "PassedTestTable": {
    "Type": "AWS::DynamoDB::Table",
    "Properties": {
      "BillingMode": "PAY_PER_REQUEST",
      "AttributeDefinitions": [
        {
          "AttributeName": "User",
          "AttributeType": "S"
        },
        {
          "AttributeName": "Test",
          "AttributeType": "S"
        }
      ],
      "KeySchema": [
        {
          "AttributeName": "User",
          "KeyType": "HASH"
        },
        {
          "AttributeName": "Test",
          "KeyType": "RANGE"
        }
      ]
    }
  },
  "FailedTestTable": {
    "Type": "AWS::DynamoDB::Table",
    "Properties": {
      "BillingMode": "PAY_PER_REQUEST",
      "AttributeDefinitions": [
        {
          "AttributeName": "User",
          "AttributeType": "S"
        },
        {
          "AttributeName": "TestTime",
          "AttributeType": "S"
        }
      ],
      "KeySchema": [
        {
          "AttributeName": "User",
          "KeyType": "HASH"
        },
        {
          "AttributeName": "TestTime",
          "KeyType": "RANGE"
        }
      ]
    }
  },
  "ApiKeyLookupTable": {
    "Type": "AWS::DynamoDB::Table",
    "Properties": {
      "BillingMode": "PAY_PER_REQUEST",
      "AttributeDefinitions": [
        {
          "AttributeName": "ApiKey",
          "AttributeType": "S"
        }
      ],
      "KeySchema": [
        {
          "AttributeName": "ApiKey",
          "KeyType": "HASH"
        }
      ]
    }
  },
  "GameFunction": {
    "Type": "AWS::Serverless::Function",
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.GameFunction::FunctionHandler",
      "Policies": [
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": "bedrock:*",
              "Resource": "*"
            }
          ]
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "PassedTestTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "FailedTestTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "AwsAccountTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "InstructionCacheTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "ApiKeyLookupTable"
            }
          }
        },
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": [
                "apigateway:GET"
              ],
              "Resource": [
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/apikeys"
                }
              ]
            }
          ]
        }
      ],
      "Environment": {
        "Variables": {
          "PASSED_TEST_TABLE": {
            "Ref": "PassedTestTable"
          },
          "FAILED_TEST_TABLE": {
            "Ref": "FailedTestTable"
          },
          "AWS_ACCOUNT_TABLE": {
            "Ref": "AwsAccountTable"
          },
          "INSTRUCTION_CACHE_TABLE": {
            "Ref": "InstructionCacheTable"
          },
          "API_KEY_LOOKUP_TABLE": {
            "Ref": "ApiKeyLookupTable"
          },
          "SECRET_HASH": {
            "Ref": "SecretHash"
          }
        }
      },
      "Events": {
        "ApiEvent": {
          "Type": "Api",
          "Properties": {
            "Path": "/game",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Auth": {
              "ApiKeyRequired": true
            }
          }
        },
        "ProxyApiCors": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Path": "/game",
            "Method": "options",
            "Auth": {
              "ApiKeyRequired": false
            }
          }
        }
      }
    }
  },
  "KeyGenFunction": {
    "Type": "AWS::Serverless::Function",
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.KeyGenFunction::FunctionHandler",
      "Environment": {
        "Variables": {
          "RestApiId": {
            "Ref": "ApiGatewayApi"
          },
          "SECRET_HASH": {
            "Ref": "SecretHash"
          },
          "UsagePlanId": {
            "Ref": "APIUsagePlan"
          },
          "API_KEY_LOOKUP_TABLE": {
            "Ref": "ApiKeyLookupTable"
          }
        }
      },
      "Policies": [
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "ApiKeyLookupTable"
            }
          }
        },
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": [
                "apigateway:POST",
                "apigateway:GET",
                "apigateway:DELETE"
              ],
              "Resource": [
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/apikeys"
                },
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/apikeys/*"
                },
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/usageplans/*/keys"
                },
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/usageplans/*/keys/*"
                }
              ]
            }
          ]
        }
      ],
      "Events": {
        "ApiEvent": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "KeyGenApiGatewayApi"
            },
            "Path": "/keygen",
            "Method": "get"
          }
        }
      }
    }
  },
  "KeyTestFunction": {
    "Type": "AWS::Serverless::Function",
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.KeyTestFunction::FunctionHandler",
      "Environment": {
        "Variables": {
          "SECRET_HASH": {
            "Ref": "SecretHash"
          }
        }
      },
      "Events": {
        "ApiEvent": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Path": "/keytest",
            "Method": "get"
          }
        }
      }
    }
  },
  "AwsAccountFunction": {
    "Type": "AWS::Serverless::Function",
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.AwsAccountFunction::FunctionHandler",
      "Policies": [
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "AwsAccountTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "ApiKeyLookupTable"
            }
          }
        },
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": [
                "apigateway:GET"
              ],
              "Resource": [
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/apikeys"
                }
              ]
            }
          ]
        }
      ],
      "Environment": {
        "Variables": {
          "AWS_ACCOUNT_TABLE": {
            "Ref": "AwsAccountTable"
          },
          "API_KEY_LOOKUP_TABLE": {
            "Ref": "ApiKeyLookupTable"
          },
          "SECRET_HASH": {
            "Ref": "SecretHash"
          }
        }
      },
      "Events": {
        "ApiEvent": {
          "Type": "Api",
          "Properties": {
            "Path": "/awsaccount",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Auth": {
              "ApiKeyRequired": true
            }
          }
        },
        "ProxyApiCors": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Path": "/awsaccount",
            "Method": "options",
            "Auth": {
              "ApiKeyRequired": false
            }
          }
        }
      }
    }
  },
  "GraderFunction": {
    "Type": "AWS::Serverless::Function",
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.GraderFunction::FunctionHandler",
      "Policies": [
        {
          "S3CrudPolicy": {
            "BucketName": {
              "Ref": "TestResultBucket"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "PassedTestTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "FailedTestTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "AwsAccountTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "ApiKeyLookupTable"
            }
          }
        },
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": [
                "apigateway:GET"
              ],
              "Resource": [
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/apikeys"
                }
              ]
            }
          ]
        }
      ],
      "Environment": {
        "Variables": {
          "TEST_RESULT_Bucket": {
            "Ref": "TestResultBucket"
          },
          "PASSED_TEST_TABLE": {
            "Ref": "PassedTestTable"
          },
          "FAILED_TEST_TABLE": {
            "Ref": "FailedTestTable"
          },
          "AWS_ACCOUNT_TABLE": {
            "Ref": "AwsAccountTable"
          },
          "API_KEY_LOOKUP_TABLE": {
            "Ref": "ApiKeyLookupTable"
          },
          "SECRET_HASH": {
            "Ref": "SecretHash"
          }
        }
      },
      "Events": {
        "ApiEvent": {
          "Type": "Api",
          "Properties": {
            "Path": "/grader",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Auth": {
              "ApiKeyRequired": true
            }
          }
        },
        "ProxyApiCors": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Path": "/grader",
            "Method": "options",
            "Auth": {
              "ApiKeyRequired": false
            }
          }
        }
      }
    }
  },
  "GetPassedTestFunction": {
    "Type": "AWS::Serverless::Function",
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.MarksFunction::GetPassedTestHandler",
      "Policies": [
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "PassedTestTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "AwsAccountTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "ApiKeyLookupTable"
            }
          }
        },
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": [
                "apigateway:GET"
              ],
              "Resource": [
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/apikeys"
                }
              ]
            }
          ]
        }
      ],
      "Environment": {
        "Variables": {
          "PASSED_TEST_TABLE": {
            "Ref": "PassedTestTable"
          },
          "AWS_ACCOUNT_TABLE": {
            "Ref": "AwsAccountTable"
          },
          "API_KEY_LOOKUP_TABLE": {
            "Ref": "ApiKeyLookupTable"
          },
          "SECRET_HASH": {
            "Ref": "SecretHash"
          }
        }
      },
      "Events": {
        "ApiEvent": {
          "Type": "Api",
          "Properties": {
            "Path": "/getpassedtest",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Auth": {
              "ApiKeyRequired": true
            }
          }
        },
        "ProxyApiCors": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Path": "/getpassedtest",
            "Method": "options",
            "Auth": {
              "ApiKeyRequired": false
            }
          }
        }
      }
    }
  },
  "GetTheLastFailedTestFunction": {
    "Type": "AWS::Serverless::Function",
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.MarksFunction::GetTheLastFailedTestHandler",
      "Policies": [
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "FailedTestTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "AwsAccountTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "ApiKeyLookupTable"
            }
          }
        },
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": [
                "apigateway:GET"
              ],
              "Resource": [
                {
                  "Fn::Sub": "arn:aws:apigateway:${AWS::Region}::/apikeys"
                }
              ]
            }
          ]
        }
      ],
      "Environment": {
        "Variables": {
          "FAILED_TEST_TABLE": {
            "Ref": "FailedTestTable"
          },
          "AWS_ACCOUNT_TABLE": {
            "Ref": "AwsAccountTable"
          },
          "API_KEY_LOOKUP_TABLE": {
            "Ref": "ApiKeyLookupTable"
          },
          "SECRET_HASH": {
            "Ref": "SecretHash"
          }
        }
      },
      "Events": {
        "ApiEvent": {
          "Type": "Api",
          "Properties": {
            "Path": "/getthelastfailedtest",
            "Method": "GET",
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Auth": {
              "ApiKeyRequired": true
            }
          }
        },
        "ProxyApiCors": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Path": "/getthelastfailedtest",
            "Method": "options",
            "Auth": {
              "ApiKeyRequired": false
            }
          }
        }
      }
    }
  },
  "ResetMarksFunction": {
    "Type": "AWS::Serverless::Function",
    "Metadata": {
      "com.aws.cloudformation.Context": {
        "why": "Students restart their own grading progress without replacing keys or account links.",
        "must": [
          "Derive the student exclusively from the validated API key; never accept a target user.",
          "Delete only that student's passed and failed records; never scan or delete tables."
        ]
      }
    },
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.ResetMarksFunction::ResetMarksHandler",
      "Timeout": 29,
      "Policies": [
        {
          "Statement": [
            {
              "Effect": "Allow",
              "Action": [
                "dynamodb:Query",
                "dynamodb:DeleteItem"
              ],
              "Resource": [
                {
                  "Fn::GetAtt": [
                    "PassedTestTable",
                    "Arn"
                  ]
                },
                {
                  "Fn::GetAtt": [
                    "FailedTestTable",
                    "Arn"
                  ]
                }
              ]
            },
            {
              "Effect": "Allow",
              "Action": [
                "dynamodb:GetItem",
                "dynamodb:PutItem"
              ],
              "Resource": {
                "Fn::GetAtt": [
                  "ApiKeyLookupTable",
                  "Arn"
                ]
              }
            },
            {
              "Effect": "Allow",
              "Action": "apigateway:GET",
              "Resource": {
                "Fn::Sub": "arn:${AWS::Partition}:apigateway:${AWS::Region}::/apikeys"
              }
            }
          ]
        }
      ],
      "Environment": {
        "Variables": {
          "PASSED_TEST_TABLE": {
            "Ref": "PassedTestTable"
          },
          "FAILED_TEST_TABLE": {
            "Ref": "FailedTestTable"
          },
          "API_KEY_LOOKUP_TABLE": {
            "Ref": "ApiKeyLookupTable"
          }
        }
      },
      "Events": {
        "ApiEvent": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Path": "/resetmarks",
            "Method": "POST",
            "Auth": {
              "ApiKeyRequired": true
            }
          }
        },
        "ProxyApiCors": {
          "Type": "Api",
          "Properties": {
            "RestApiId": {
              "Ref": "ApiGatewayApi"
            },
            "Path": "/resetmarks",
            "Method": "options",
            "Auth": {
              "ApiKeyRequired": false
            }
          }
        }
      }
    }
  },
  "StepFunctionGraderFunction": {
    "Type": "AWS::Serverless::Function",
    "Properties": {
      "CodeUri": "./src/ServerlessAPI",
      "Handler": "ServerlessAPI::ServerlessAPI.Functions.GraderFunction::StepFunctionHandler",
      "Policies": [
        {
          "S3CrudPolicy": {
            "BucketName": {
              "Ref": "TestResultBucket"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "PassedTestTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "FailedTestTable"
            }
          }
        },
        {
          "DynamoDBCrudPolicy": {
            "TableName": {
              "Ref": "AwsAccountTable"
            }
          }
        }
      ],
      "Environment": {
        "Variables": {
          "TEST_RESULT_Bucket": {
            "Ref": "TestResultBucket"
          },
          "PASSED_TEST_TABLE": {
            "Ref": "PassedTestTable"
          },
          "FAILED_TEST_TABLE": {
            "Ref": "FailedTestTable"
          },
          "AWS_ACCOUNT_TABLE": {
            "Ref": "AwsAccountTable"
          },
          "SECRET_HASH": {
            "Ref": "SecretHash"
          }
        }
      }
    }
  },
  "ApplicationResourceGroup": {
    "Type": "AWS::ResourceGroups::Group",
    "Properties": {
      "Name": {
        "Fn::Sub": "ApplicationInsights-SAM-${AWS::StackName}"
      },
      "ResourceQuery": {
        "Type": "CLOUDFORMATION_STACK_1_0"
      }
    }
  },
  "ApplicationInsightsMonitoring": {
    "Type": "AWS::ApplicationInsights::Application",
    "Properties": {
      "ResourceGroupName": {
        "Ref": "ApplicationResourceGroup"
      },
      "AutoConfigurationEnabled": "true"
    }
  }
} as Record<string, WarriorResourceDefinition>;

import boto3


def test_check(json_input):
    sqs = boto3.client("sqs", region_name=json_input["aws_region"])
    url = sqs.get_queue_url(QueueName=json_input["answer_queue_name"])["QueueUrl"]
    assert url.endswith(json_input["answer_queue_name"])

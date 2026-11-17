// Tipe protobuf untuk /cosmos.evm.erc20.v1.MsgConvertCoin. Field: coin=1 {denom=1, amount=2}, receiver=2, sender=3.
// Bentuk ini dikonfirmasi dari tx on-chain C54FCAB6… (lihat docs/spike-verification.md baris 16).
import { BinaryWriter } from "cosmjs-types/binary";
export const MSG_CONVERT_COIN_TYPE = "/cosmos.evm.erc20.v1.MsgConvertCoin";
export const MsgConvertCoinType = {
  encode(msg, writer = BinaryWriter.create()) {
    const coin = writer.uint32(10).fork();
    coin.uint32(10).string(msg.coin.denom);
    coin.uint32(18).string(msg.coin.amount);
    coin.ldelim();
    writer.uint32(18).string(msg.receiver);
    writer.uint32(26).string(msg.sender);
    return writer;
  },
  fromPartial(o) {
    return { coin: { denom: o.coin.denom, amount: String(o.coin.amount) }, receiver: o.receiver, sender: o.sender };
  },
};

// Bytes protobuf siap pakai (dilewatkan ke sendEth sebagai pre-encoded).
export const encodeMsgConvertCoin = (msg) => MsgConvertCoinType.encode(MsgConvertCoinType.fromPartial(msg)).finish();
